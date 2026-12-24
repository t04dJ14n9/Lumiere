import { AnnotationEdits } from "./annotation-edits";
import { annotationKey } from "@embedpdf/engine-core/public";
import type {
  AnnotationCapability,
  AnnotationRef,
} from "@embedpdf/react/annotation";
import type { DocumentsCapability } from "@embedpdf/react/runtime";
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

/**
 * The write that brings back VSCodian's annotations. Its events carry this id as
 * `origin.transaction.id`, which tells the file's annotations from new ones.
 */
export const RESTORE_OP_ID = "vscodian-restore-annotations";

/** Where a session reads the load it belongs to and sends its messages. */
export interface SessionHost {
  post(message: OutgoingMessage): void;
  loadState(): LoadState | undefined;
  /** The viewer shows this file text from the host now (another editor's save). */
  keepStoreText(text: string | undefined): void;
  /**
   * Empty the undo history. EmbedPDF records every delete in it, so Undo
   * would take back a removal that was another editor's.
   */
  forgetUndoSteps(): void;
}

interface LoadState {
  load: number;
  sha256: string;
  /** The annotation file's text as this viewer last had it from the host. */
  annotations?: string;
}

interface StoreUpdate {
  sha256: string;
  revision: number;
  load?: number;
  save?: number;
  text: string | undefined;
}

type Change = "create" | "update" | "delete";

/**
 * What the save session of one open document knows: which annotations are
 * VSCodian's, and the work in flight. Saves are made one at a time, in the
 * order they were asked for, and each is sent without waiting for the host to
 * answer the one before; none starts before the file's own annotations are
 * back, or it would save a file without them.
 */
export class StoreSession {
  readonly ownership = new AnnotationOwnership();
  private chain: Promise<void> = Promise.resolve();
  private readonly edits = new AnnotationEdits();
  // EmbedPDF tags imports, but its delete API has no transaction ID.
  private readonly deleting = new Set<string>();
  private lastRevision = 0;
  private resync = false;
  private started = false;
  private saveQueued = false;
  /**
   * Writes of the PDF over the file that the host has not confirmed, by
   * number: VSCodian's annotations as they were when the PDF was taken, and
   * those of them changed since, whose change that PDF does not have.
   */
  private readonly pdfWrites = new Map<
    number,
    { sent: ReadonlySet<string>; changedSince: Set<string> }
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
      this.edits.rememberImport(text, restored.refMap);
      try {
        this.edits.observe(
          await exportStoreText(this.annotation, this.ownership),
        );
      } catch (error) {
        if (this.load !== undefined) {
          this.failed(this.load, error);
        }
      }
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

  /** A change EmbedPDF has saved: VSCodian's go to the file, a PDF's own are reported. */
  committed(
    type: Change,
    refs: readonly AnnotationRef[],
    origin: { transaction?: { id: string } | undefined },
  ): void {
    const keys = refs.map(annotationKey);
    if (type === "delete" && keys.some((key) => this.deleting.has(key))) {
      return;
    }
    if (origin.transaction?.id === RESTORE_OP_ID) {
      this.ownership.imported(keys);
      return;
    }
    const owners = new Set(
      keys.map((key) => {
        const owner = this.ownership.change(type, key);
        if (owner === "store") {
          this.edits.record(key, type);
        }
        return owner;
      }),
    );
    this.changedWhilePdfWrites(keys);
    if (owners.has("store")) {
      this.saveStore();
    }
    const load = this.host.loadState()?.load;
    if (owners.has("pdf") && load !== undefined) {
      this.host.post({ type: "annotationEmbeddedEdit", load });
    }
  }

  /** Annotations were read again: an Undo or Redo may have brought VSCodian's back. */
  resynced(): void {
    // Which changed is not known: any a pending PDF write took may have.
    for (const { sent, changedSince } of this.pdfWrites.values()) {
      for (const key of sent) {
        changedSince.add(key);
      }
    }
    if (this.started) {
      this.resync = true;
      this.saveStore();
    }
  }

  /** Save VSCodian's annotations; changes that come while a save is queued share it. */
  saveStore(): void {
    if (this.saveQueued || this.fileLeftAlone) {
      return;
    }
    this.saveQueued = true;
    this.run(
      async (state) => {
        if (this.fileLeftAlone) {
          return;
        }
        const history = this.resync;
        this.resync = false;
        let sending: number | undefined;
        try {
          // An export still belongs to its original hash across Save into This PDF.
          const own = new Set(this.ownership.keys());
          const batch = this.edits.snapshot();
          const text = await exportStoreText(this.annotation, {
            isOwn: (key) => own.has(key),
          });
          this.edits.observe(text, history || this.resync ? batch : undefined);
          const edits = this.edits.prepare(text, batch);
          sending = edits.save;
          this.host.post({
            type: "annotationStoreSave",
            load: state.load,
            sha256: state.sha256,
            ...edits,
          });
        } catch (error) {
          this.resync ||= history;
          if (sending !== undefined) {
            this.storeFailed(sending);
          }
          this.failed(state.load, error);
        }
      },
      // A change from here on needs a save of its own: this one reads now.
      () => {
        this.saveQueued = false;
        if (
          this.load !== undefined &&
          this.host.loadState()?.load !== this.load
        ) {
          this.error(
            t("The PDF load changed before the annotations could be saved."),
          );
        }
      },
    );
  }

  /** The save number acknowledges local edits even if a newer revision arrived first. */
  showStoreFile(change: StoreUpdate): void {
    this.run(async (state) => {
      if (
        this.fileLeftAlone ||
        state.sha256 !== change.sha256 ||
        (change.load !== undefined && state.load !== change.load)
      ) {
        return;
      }
      const next =
        change.revision < this.lastRevision ? state.annotations : change.text;
      const confirmed = this.edits.confirmsSnapshot(change.save, next);
      if (change.save !== undefined) {
        this.edits.settle(change.save, true);
      }
      this.lastRevision = Math.max(this.lastRevision, change.revision);
      this.host.keepStoreText(next);
      // The save's export already observed these marks, even if the page has
      // sent newer edits since.
      if (!confirmed) {
        await this.showMergedAnnotations(next);
      }
    });
  }

  private async showMergedAnnotations(next: string | undefined): Promise<void> {
    this.edits.forgetSentMarks();
    try {
      const lost = await showStoreFile(
        this.annotation,
        this.ownership,
        {
          deleting: this.deleting,
          protects: (id, key) => this.resync || this.edits.protects(id, key),
          next,
          removed: () => this.host.forgetUndoSteps(),
        },
        RESTORE_OP_ID,
      );
      if (lost === undefined) {
        this.leaveFileAlone(
          t(
            "The annotation file kept for this PDF was saved by another editor in a form this viewer cannot show. It is left as it is, and annotations made now are not saved to it.",
          ),
        );
        return;
      }
      const shown = await exportStoreText(this.annotation, this.ownership);
      // Undo reports no refs. Its queued save needs the pre-Undo baseline.
      if (!this.resync) {
        this.edits.observe(shown);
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
    }
  }

  get awaitingEdits(): number {
    return this.edits.awaiting;
  }

  storeFailed(save: number): void {
    this.edits.settle(save, false);
  }

  /**
   * The note in `ref`'s field as it would be kept, or null when there is
   * nothing to keep. A tab closed with the focus in the field commits
   * nothing, so the host holds this until a save with the mark arrives.
   */
  noteDraft(ref: AnnotationRef, text: string | null): void {
    const state = this.host.loadState();
    const id = this.edits.idOf(annotationKey(ref));
    if (id && state && (this.load === undefined || state.load === this.load)) {
      this.host.post({
        type: "annotationNoteDraft",
        load: state.load,
        sha256: state.sha256,
        id,
        text,
      });
    }
  }

  /**
   * The host wrote PDF write `write` over the file, and the viewer now has
   * its hash. What went into it is the PDF's now. VSCodian's made since are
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
      for (const key of this.ownership.keys()) {
        this.edits.record(key, "create");
      }
      this.saveStore();
    }
  }

  /** PDF write `write` failed: what it took stays VSCodian's. */
  pdfWriteFailed(write: number): void {
    this.pdfWrites.delete(write);
  }

  /**
   * VSCodian's annotations shown now: a deleted one stays VSCodian's for Undo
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
