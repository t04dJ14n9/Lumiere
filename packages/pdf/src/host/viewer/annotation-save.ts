import { t } from "@workshop/l10n";
import type { HostMessage, ViewerMessage } from "../../shared/messages";
import type { PdfFiles } from "../../shared/host";
import { hashInSlices } from "../pdf-hash";
import type { PdfSource } from "./source";

export type AnnotationDirty = "clean" | "saving" | "failed";

/** A PDF write the disk changed under: Keep mine writes `data` anyway. */
export interface PdfWriteConflict {
  data: ArrayBuffer;
  load: number;
  /** The viewer's number for the write, which its result names. */
  write: number;
  /**
   * What the PDF's bookmarks were keyed by when the conflict was found. A
   * reload may replace the load meanwhile, and the bookmarks of the file it
   * showed are not those of the bytes Keep mine writes.
   */
  bookmarksFrom?: string | undefined;
}

/** A failed overwrite retains its payload, not permission to replace any later revision. */
export interface UnwrittenKeep {
  conflict: PdfWriteConflict;
  targetHash: string | undefined;
}

export type KeepResult = "written" | "conflict" | "discarded" | UnwrittenKeep;

/** Collaborator for in-place annotation overwrite on the open PDF. */
export class AnnotationSave {
  dirty: AnnotationDirty = "clean";
  /** Saves and Keep mine run one at a time, in the order they came. */
  private queue: Promise<void> = Promise.resolve();
  /**
   * The file's hashes during the viewer's current load: as loaded, then as
   * this editor wrote it. A viewer that saves again before the last result
   * reaches it still names an earlier one as its base. Set by `loaded` when
   * the bytes are sent, not read from the source later: by then a reload may
   * have replaced its hash.
   */
  private known = {
    load: Number.NaN,
    /** The newest of `hashes`: what the PDF's bookmarks are keyed by. */
    current: undefined as string | undefined,
    hashes: new Set<string>(),
  };
  /**
   * Writes into the PDF the reader asked for (Save into This PDF, Retry) and
   * the viewer has not answered yet, for one load. The viewer is untrusted:
   * a PDF it sends unasked is never written.
   */
  private requested = { load: Number.NaN, count: 0 };

  constructor(
    private readonly fileUri: string,
    private readonly files: PdfFiles,
    private readonly source: PdfSource,
    private readonly deps: {
      isCurrentLoad: (load: number) => boolean;
      post: (message: HostMessage) => void;
      error: (message: string) => void;
      conflict: (payload: PdfWriteConflict) => void;
      failed: (message: string, load: number) => void;
      saved: () => void;
      /** The PDF was rewritten: its bookmarks, keyed by the bytes it had, move to the new ones. */
      rewrote: (change: { from: string; to: string }) => void;
    },
  ) {}

  markFailed(): void {
    this.dirty = "failed";
  }

  /** The old page will never answer. The ready handler itself loads any held change. */
  newViewer(): void {
    if (this.requested.count > 0) {
      this.requested = { load: Number.NaN, count: 0 };
      this.source.resumeChanges(false);
    }
  }

  /** The reader asked the viewer of `load` for the PDF to write over the file. */
  request(load: number): void {
    if (this.requested.load !== load) {
      this.requested = { load, count: 0 };
    }
    this.requested.count++;
  }

  /** Use up one request of `load`; false when there is none. */
  private takeRequest(load: number): boolean {
    if (this.requested.load !== load || this.requested.count === 0) {
      return false;
    }
    this.requested.count--;
    return true;
  }

  /** Check Retry's target in the write queue, immediately before using the retained bytes. */
  keepMine(
    conflict: PdfWriteConflict,
    pendingRetry?: () => UnwrittenKeep | undefined,
  ): Promise<KeepResult> {
    return this.enqueue(async () => {
      // Hashed before the disk check: the check is the last await before the write.
      const bytes = new Uint8Array(conflict.data);
      const sha256 = await hashInSlices(bytes);
      const targetHash = await this.source.diskHash().catch(() => undefined);
      const retry = pendingRetry?.();
      if (pendingRetry && !retry) {
        return "discarded";
      }
      if (
        retry &&
        (!targetHash ||
          targetHash !== retry.targetHash ||
          this.source.hasHeldChange)
      ) {
        this.deps.conflict(conflict);
        return "conflict";
      }
      return (await this.keepMineNow(conflict, bytes, sha256))
        ? "written"
        : { conflict, targetHash };
    });
  }

  save(
    message: Extract<ViewerMessage, { type: "annotationSave" }>,
  ): Promise<void> {
    return this.enqueue(() => this.saveNow(message));
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** The viewer was sent the bytes hashing to `sha256` as load `load`. */
  loaded(load: number, sha256: string): void {
    this.known = { load, current: sha256, hashes: new Set([sha256]) };
    // A PDF write asked of an earlier load is never answered: the viewer drops
    // it for bytes it no longer has. End the hold its confirm started.
    if (this.requested.count > 0 && this.requested.load !== load) {
      this.requested = { load: Number.NaN, count: 0 };
      this.releaseSaveHold();
    }
  }

  /**
   * The viewer could not make the PDF it was asked for: that request is
   * answered. No save follows to end the hold the Save-into-PDF confirm
   * started, so the caller ends it, after it has reported the failure: a
   * disk change held until now starts a reload, and the failure is stale
   * once that has begun. False when no request was waiting: the viewer is
   * untrusted, and a failure nobody asked for is not one.
   */
  exportFailed(load: number): boolean {
    return this.takeRequest(load);
  }

  /**
   * Whether the file on disk is as the viewer's load had it: as loaded, or
   * as this editor wrote it since. Not the source's hash: a reload still
   * reading the annotation store has already replaced that with bytes the
   * viewer has not been sent.
   */
  private async diskIsKnown(load: number): Promise<boolean> {
    try {
      const disk = await this.source.diskHash();
      return disk === undefined || this.knows(load, disk);
    } catch {
      return false;
    }
  }

  /** Whether `sha256` is the file as the viewer's load had it at some point. */
  knows(load: number, sha256: string): boolean {
    return this.known.load === load && this.known.hashes.has(sha256);
  }

  private wrote(load: number, sha256: string): void {
    this.source.acceptWrite(sha256);
    if (this.known.load === load) {
      this.known.hashes.add(sha256);
      this.known.current = sha256;
    }
  }

  private async keepMineNow(
    conflict: PdfWriteConflict,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<boolean> {
    // The user confirmed the overwrite: write even if a watcher reload has
    // already begun, so the choice is never a silent no-op (#980).
    if (!this.files.writeAtomic) {
      this.reportCannotOverwrite(conflict.load, conflict.write);
      return false;
    }
    // While the viewer has the conflict's load, `known` is as new as it gets;
    // after a reload it is the reload's, and the conflict remembers its own.
    const bookmarksFrom =
      this.known.load === conflict.load
        ? this.known.current
        : conflict.bookmarksFrom;
    return this.write(
      this.files.writeAtomic,
      { ...conflict, bookmarksFrom },
      bytes,
      sha256,
    );
  }

  private async saveNow(
    message: Extract<ViewerMessage, { type: "annotationSave" }>,
  ): Promise<void> {
    const requested = this.takeRequest(message.load);
    if (!this.deps.isCurrentLoad(message.load)) {
      this.reportReloaded(message);
      if (requested) {
        this.releaseSaveHold();
      }
      return;
    }
    if (!requested) {
      this.deps.error(
        t(
          "The PDF viewer sent the PDF to write although it was not asked to; the file is left as it is.",
        ),
      );
      return;
    }
    if (!this.knows(message.load, message.baseSha256)) {
      this.reportConflict(
        message,
        "The PDF changed since this editor loaded it.",
      );
      return;
    }
    if (!this.files.writeAtomic) {
      this.reportCannotOverwrite(message.load, message.write);
      this.releaseSaveHold();
      return;
    }
    // Hashed before the disk check: the check is the last await before the write.
    const bytes = new Uint8Array(message.data);
    const sha256 = await hashInSlices(bytes);
    const diskMatches = await this.diskIsKnown(message.load);
    // A reload during the check gave the viewer other bytes than these; a
    // conflict could no longer be settled with Keep mine.
    if (!this.deps.isCurrentLoad(message.load)) {
      this.reportReloaded(message);
      this.releaseSaveHold();
      return;
    }
    // The watcher may have read a replacement after the hash took its
    // snapshot. The dialog's hold keeps the load current, not the disk.
    if (!diskMatches || this.source.hasHeldChange) {
      this.reportConflict(message, "The PDF was modified on disk.");
      return;
    }
    await this.write(
      this.files.writeAtomic,
      { load: message.load, write: message.write },
      bytes,
      sha256,
    );
    this.releaseSaveHold();
  }

  /**
   * End a Save-into-PDF confirm hold when no conflict dialog will follow. A
   * disk change held meanwhile is delivered, unless this editor's own write
   * replaced it (`expectWrite`).
   */
  private releaseSaveHold(): void {
    this.source.resumeChanges(true);
  }

  /** Write `bytes` over the file and tell the viewer whether it worked; so says the result. */
  private async write(
    writeAtomic: NonNullable<PdfFiles["writeAtomic"]>,
    {
      load,
      write,
      bookmarksFrom,
    }: Pick<PdfWriteConflict, "load" | "write" | "bookmarksFrom">,
    bytes: Uint8Array,
    sha256: string,
  ): Promise<boolean> {
    // The hash the PDF's bookmarks are keyed by, read before the write replaces
    // it. Not the source's: a watcher load that Keep mine overtakes has already
    // replaced that with the bytes it read and never sends.
    const from = bookmarksFrom ?? this.known.current;
    this.source.expectWrite(sha256);
    this.dirty = "saving";
    let to: string | undefined;
    try {
      const written = await writeAtomic(this.fileUri, bytes, sha256);
      // The PDF is rewritten from here on, whatever is reported after it.
      to = written.sha256;
      this.wrote(load, written.sha256);
      this.dirty = "clean";
      this.deps.saved();
      this.deps.post({
        type: "annotationSaveResult",
        load,
        write,
        ok: true,
        sha256: written.sha256,
      });
    } catch (error) {
      this.dirty = "failed";
      this.source.writeFailed();
      const text = error instanceof Error ? error.message : String(error);
      this.deps.error(t("Could not save PDF annotations: {0}", text));
      this.deps.failed(text, load);
      this.deps.post({
        type: "annotationSaveResult",
        load,
        write,
        ok: false,
        reason: "error",
        message: text,
      });
    }
    // After the result: a listener that throws must not turn a written save into a failed one.
    if (from !== undefined && to !== undefined && from !== to) {
      this.deps.rewrote({ from, to });
    }
    return to !== undefined;
  }

  /**
   * A reload replaced the bytes this save was made on, so the write did not
   * happen. The viewer must hear that: with no result it keeps waiting. Not a
   * conflict: the reload already took the disk version, so there is no Keep
   * mine choice to settle. A Keep mine already offered still writes (#980).
   */
  private reportCannotOverwrite(load: number, write: number): void {
    this.dirty = "failed";
    this.deps.error(t("This host cannot overwrite PDF files in place."));
    this.deps.post({
      type: "annotationSaveResult",
      load,
      write,
      ok: false,
      reason: "error",
      message: "writeAtomic is unavailable",
    });
  }

  private reportReloaded(
    message: Extract<ViewerMessage, { type: "annotationSave" }>,
  ): void {
    this.deps.post({
      type: "annotationSaveResult",
      load: message.load,
      write: message.write,
      ok: false,
      reason: "error",
      message: "The PDF was reloaded before the annotations were saved.",
    });
  }

  private reportConflict(
    message: Extract<ViewerMessage, { type: "annotationSave" }>,
    text: string,
  ): void {
    this.deps.conflict({
      data: message.data,
      load: message.load,
      write: message.write,
      bookmarksFrom:
        this.known.load === message.load ? this.known.current : undefined,
    });
    this.deps.post({
      type: "annotationSaveResult",
      load: message.load,
      write: message.write,
      ok: false,
      reason: "conflict",
      message: text,
    });
  }
}
