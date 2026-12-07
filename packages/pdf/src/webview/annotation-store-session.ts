import { annotationKey } from "@embedpdf/engine-core/public";
import type {
  AnnotationCapability,
  AnnotationRef,
} from "@embedpdf/react/annotation";
import type { DocumentsCapability } from "@embedpdf/react/runtime";
import { mergeAnnotationFile } from "../shared/annotation-merge";
import { AnnotationOwnership } from "../shared/annotation-ownership";
import {
  downloadPdf,
  exportStoreText,
  restoreStoredAnnotations,
} from "./annotation-persist";
import { showStoreFile } from "./annotation-store-sync";
import type { OutgoingMessage } from "./outbox";
import { t } from "@workshop/l10n";

/**
 * Numbers the PDF writes of every session on this page, so a result for a
 * write of an earlier load can never settle a later one's.
 */
let lastPdfWrite = 0;

/** Numbers the saves of the annotation file of every session on this page, for the same reason. */
let lastStoreSave = 0;

/**
 * The write that brings back Lumiere's annotations. Its events carry this id as
 * `origin.transaction.id`, which tells the file's annotations from new ones.
 */
export const RESTORE_OP_ID = "lumiere-restore-annotations";

/** Where a session reads the load it belongs to and sends its messages. */
export interface SessionHost {
  post(message: OutgoingMessage): void;
  loadState(): LoadState | undefined;
  /** The viewer's base for the annotation file is this text now: what the host kept of its own save, or another editor's save it shows. */
  keepStoreText(text: string | undefined): void;
}

interface LoadState {
  load: number;
  sha256: string;
  /** The annotation file's text as this viewer last had it from the host, or as the host kept this viewer's own save of it: its base. */
  annotations?: string;
}

type Change = "create" | "update" | "delete";

/** The host kept this viewer's save number `save` of the file for `sha256` (`annotationStoreSaved`). */
export interface StoreSaved {
  load: number;
  sha256: string;
  save: number;
}

/**
 * What the save session of one open document knows: which annotations are
 * Lumiere's, and the work in flight. Writes to the host run one at a time, in
 * the order they were asked for, and none starts before the file's own
 * annotations are back, or it would save a file without them.
 */
export class StoreSession {
  readonly ownership = new AnnotationOwnership();
  private chain: Promise<void> = Promise.resolve();
  private started = false;
  private saveQueued = false;
  /**
   * Writes of the PDF over the file that the host has not confirmed, by
   * number: Lumiere's annotations as they were when the PDF was taken, and
   * those of them changed since, whose change that PDF does not have.
   */
  private readonly pdfWrites = new Map<
    number,
    { sent: ReadonlySet<string>; changedSince: Set<string> }
  >();
  /**
   * Saves of the annotation file that the host has not confirmed, by number:
   * what was sent. The base moves to it when the host confirms (`storeSaved`).
   * One the host failed is never confirmed, and nothing says which: they all
   * stay until a later one is confirmed. Dropping any earlier would lose the
   * base of a write that is only slow.
   */
  private readonly unconfirmedSaves = new Map<
    number,
    { sha256: string; text: string | undefined }
  >();
  /** The file could not be read back: saving would replace what is in it with less. */
  private fileLeftAlone = false;
  private markRestored: () => void = () => undefined;
  private readonly restored = new Promise<void>((resolve) => {
    this.markRestored = resolve;
  });

  /**
   * The load this session's document came with. The `load` message of the
   * next bytes switches the page's load state while this document's work
   * may still be queued: that work must not be filed under the new load.
   */
  private readonly load: number | undefined;

  constructor(
    private readonly annotation: AnnotationCapability,
    private readonly host: SessionHost,
  ) {
    this.load = host.loadState()?.load;
  }

  /** Bring back the file's annotations, once; `ready` is false when this document's could not be read. */
  restore(ready: boolean): void {
    if (this.started) {
      return;
    }
    this.started = true;
    const text = ready ? this.host.loadState()?.annotations : undefined;
    void this.restoreText(text).finally(this.markRestored);
  }

  private async restoreText(text: string | undefined): Promise<void> {
    if (text === undefined) {
      return;
    }
    try {
      const restored = await restoreStoredAnnotations(
        this.annotation,
        text,
        RESTORE_OP_ID,
      );
      if (restored.kind === "unreadable") {
        this.leaveFileAlone(
          t(
            "The annotation file kept for this PDF could not be read. It is left as it is, and annotations made now are not saved to it.",
          ),
        );
        return;
      }
      this.ownership.imported(
        restored.annotations.map((found) => annotationKey(found.ref)),
      );
      if (restored.lost > 0) {
        this.error(
          t(
            "{0} kept annotation(s) could not be restored; the next save leaves them out of the annotation file.",
            restored.lost,
          ),
        );
      }
    } catch (error) {
      this.leaveFileAlone(
        t(
          "The annotation file kept for this PDF could not be restored ({0}). It is left as it is, and annotations made now are not saved to it.",
          describe(error),
        ),
      );
    }
  }

  private leaveFileAlone(message: string): void {
    this.fileLeftAlone = true;
    this.error(message);
  }

  /** A change EmbedPDF has saved: Lumiere's go to the file, a PDF's own are reported. */
  committed(
    type: Change,
    refs: readonly AnnotationRef[],
    origin: { transaction?: { id: string } | undefined },
  ): void {
    const keys = refs.map(annotationKey);
    if (origin.transaction?.id === RESTORE_OP_ID) {
      this.ownership.imported(keys);
      return;
    }
    const owners = new Set(keys.map((key) => this.ownership.change(type, key)));
    this.changedWhilePdfWrites(keys);
    if (owners.has("store")) {
      this.saveStore();
    }
    const load = this.host.loadState()?.load;
    if (owners.has("pdf") && load !== undefined) {
      this.host.post({ type: "annotationEmbeddedEdit", load });
    }
  }

  /** Annotations were read again: an Undo or Redo may have brought Lumiere's back. */
  resynced(): void {
    // Which changed is not known: any a pending PDF write took may have.
    for (const { sent, changedSince } of this.pdfWrites.values()) {
      for (const key of sent) {
        changedSince.add(key);
      }
    }
    if (this.started) {
      this.saveStore();
    }
  }

  /** Save Lumiere's annotations; changes that come while a save is queued share it. */
  saveStore(): void {
    if (this.saveQueued || this.fileLeftAlone) {
      return;
    }
    this.saveQueued = true;
    this.run(
      async (state) => {
        // Known only once the file has been read, which a save waits for.
        if (this.fileLeftAlone) {
          return;
        }
        try {
          // Whose they are as of the hash this save is filed under: a save
          // into the PDF confirmed during the export makes some the PDF's
          // for the new hash only, and the old hash's file must keep them.
          const own = new Set(this.ownership.keys());
          const text = await exportStoreText(this.annotation, {
            isOwn: (key) => own.has(key),
          });
          const save = ++lastStoreSave;
          this.unconfirmedSaves.set(save, {
            sha256: state.sha256,
            text: text ?? undefined,
          });
          this.host.post({
            type: "annotationStoreSave",
            load: state.load,
            sha256: state.sha256,
            save,
            text,
          });
        } catch (error) {
          this.failed(state.load, error);
        }
      },
      // A change from here on needs a save of its own: this one reads now.
      () => {
        this.saveQueued = false;
      },
    );
  }

  /**
   * The host kept a save of the file: what this viewer sent is now this
   * viewer's base, which its next save is merged against and another editor's
   * file is compared with. Exactly what it sent, not the file the host wrote:
   * that has other editors' annotations this viewer may not show. In turn
   * with `showStoreFile`, which has already brought what was sent up to date
   * with any file it showed meanwhile (`bringSavesUpToDate`). A save the host
   * failed is never confirmed and leaves the base as it was, for the retry.
   */
  storeSaved(saved: StoreSaved): void {
    this.run(async (state) => {
      const sent = this.unconfirmedSaves.get(saved.save);
      if (
        state.load !== saved.load ||
        state.sha256 !== saved.sha256 ||
        sent?.sha256 !== saved.sha256
      ) {
        return;
      }
      // A confirmation is in order: an earlier save that never came was lost.
      for (const save of this.unconfirmedSaves.keys()) {
        if (save <= saved.save) {
          this.unconfirmedSaves.delete(save);
        }
      }
      this.host.keepStoreText(sent.text);
    });
  }

  /**
   * Another editor of this PDF saved: the file kept for `sha256` holds
   * `text` now. Shown in turn with this viewer's saves, then the host is
   * told, so it knows this viewer's later saves were made with it in view.
   */
  showStoreFile(change: {
    sha256: string;
    revision: number;
    text: string | undefined;
  }): void {
    this.run(async (state) => {
      if (this.fileLeftAlone || state.sha256 !== change.sha256) {
        return;
      }
      try {
        const lost = await showStoreFile(
          this.annotation,
          this.ownership,
          { previous: state.annotations, next: change.text },
          RESTORE_OP_ID,
        );
        if (lost === undefined) {
          // Unacknowledged, and no later save: one would replace the file with
          // this viewer's annotations alone.
          this.leaveFileAlone(
            t(
              "The annotation file kept for this PDF was saved by another editor in a form this viewer cannot show. It is left as it is, and annotations made now are not saved to it.",
            ),
          );
          return;
        }
        if (lost > 0) {
          this.error(
            t(
              "{0} annotation(s) saved in another editor of this PDF could not be shown here.",
              lost,
            ),
          );
        }
      } catch (error) {
        this.error(
          t(
            "Annotations saved in another editor of this PDF could not be shown here ({0}).",
            describe(error),
          ),
        );
        return;
      }
      // The PDF was opened again while the file was imported: this is not the
      // one that is shown now, and what it holds is no base of the new load's.
      if (this.host.loadState()?.load !== state.load) {
        return;
      }
      this.bringSavesUpToDate(change, state.annotations);
      // The host's step (`AnnotationStore.shown`): with nothing saved since,
      // the base before and now are the same, and this is the file.
      this.host.keepStoreText(
        mergeAnnotationFile(change.text, state.annotations, state.annotations),
      );
      this.host.post({
        type: "annotationStoreShown",
        load: state.load,
        sha256: change.sha256,
        revision: change.revision,
      });
    });
  }

  /**
   * Saves sent before another editor's file was shown were made without it,
   * and the host has not confirmed them yet. Their confirmation must not take
   * the base back from what is shown now: each becomes the file with that
   * save's own changes, which is what the display just became.
   */
  private bringSavesUpToDate(
    change: { sha256: string; text: string | undefined },
    previous: string | undefined,
  ): void {
    for (const sent of this.unconfirmedSaves.values()) {
      if (sent.sha256 === change.sha256) {
        sent.text = mergeAnnotationFile(change.text, previous, sent.text);
      }
    }
  }

  /**
   * The host wrote PDF write `write` over the file, and the viewer now has
   * its hash. What went into it is the PDF's now. Lumiere's made since are
   * saved again, under the new hash: the old one names a file no longer
   * there. One of those it took changed since, and only saving into the PDF
   * again keeps that change: the reader is told, as for any PDF annotation.
   */
  savedIntoPdf(write: number): void {
    const settled = this.pdfWrites.get(write);
    this.pdfWrites.delete(write);
    if (!settled) {
      return;
    }
    const stillOwn = this.ownership.savedIntoPdf(settled.sent);
    const load = this.host.loadState()?.load;
    if (settled.changedSince.size > 0 && load !== undefined) {
      this.host.post({ type: "annotationEmbeddedEdit", load });
    }
    if (stillOwn) {
      this.saveStore();
    }
  }

  /** PDF write `write` failed: what it took stays Lumiere's. */
  pdfWriteFailed(write: number): void {
    this.pdfWrites.delete(write);
  }

  /**
   * Lumiere's annotations shown now: a deleted one stays Lumiere's for Undo
   * but is in no PDF taken now, and Undo after the write must find it so.
   */
  private async ownShown(): Promise<Set<string>> {
    const shown = await this.annotation.export();
    return new Set(
      shown.items
        .map((item) => annotationKey(item.data.ref))
        .filter((key) => this.ownership.isOwn(key)),
    );
  }

  private changedWhilePdfWrites(keys: readonly string[]): void {
    for (const { sent, changedSince } of this.pdfWrites.values()) {
      for (const key of keys) {
        if (sent.has(key)) {
          changedSince.add(key);
        }
      }
    }
  }

  writePdf(documents: DocumentsCapability, to: "pdf" | "copy"): void {
    this.run(async (state) => {
      const write = ++lastPdfWrite;
      try {
        if (to === "pdf") {
          // Taken before the PDF: one made during the download is kept in
          // both, rather than in neither.
          this.pdfWrites.set(write, {
            sent: await this.ownShown(),
            changedSince: new Set(),
          });
        }
        const data = await downloadPdf(documents);
        this.host.post(
          to === "pdf"
            ? {
                type: "annotationSave",
                load: state.load,
                write,
                baseSha256: state.sha256,
                data,
              }
            : { type: "annotationExport", load: state.load, data },
        );
      } catch (error) {
        this.pdfWrites.delete(write);
        // The host waits for a PDF it asked for to overwrite the file: tell it
        // apart from a copy or the annotation file, which it does not wait for.
        this.failed(
          state.load,
          error,
          to === "pdf" ? "annotationWriteFailed" : "annotationSaveFailed",
        );
      }
    });
  }

  /** Queue work for the load shown when it starts, once the file's annotations are back. */
  private run(
    task: (state: LoadState) => Promise<void>,
    started: () => void = () => undefined,
  ): void {
    this.chain = this.chain
      .then(async () => {
        await this.restored;
        started();
        const state = this.host.loadState();
        // Another document's bytes arrived meanwhile: this one is gone.
        if (state && (this.load === undefined || state.load === this.load)) {
          await task(state);
        }
      })
      .catch(() => undefined);
  }

  private failed(
    load: number,
    error: unknown,
    type:
      "annotationSaveFailed" | "annotationWriteFailed" = "annotationSaveFailed",
  ): void {
    this.host.post({ type, load, message: describe(error) });
  }

  private error(message: string): void {
    this.host.post({ type: "error", message });
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
