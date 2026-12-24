import { t } from "@workshop/l10n";
import type { AnnotationViewerMessage } from "../../shared/annotation-messages";
import type { HostMessage } from "../../shared/messages";
import { Emitter, type Subscription } from "../events";
import {
  AnnotationSave,
  type KeepResult,
  type PdfWriteConflict,
  type UnwrittenKeep,
} from "./annotation-save";
import { AnnotationStore, type StoreChange } from "./annotation-store";
import type { ViewerLoads } from "./loads";
import type { ViewerPanelHost } from "./panel-types";
import type { PdfSource } from "./source";

/**
 * One editor's annotations on the host: VSCodian's own kept in a file outside
 * the PDF (`AnnotationStore`), and the PDF overwritten with them only when
 * the reader asks (`AnnotationSave`), with the events the extension shows.
 */
export class PanelAnnotations implements Subscription {
  /** Disk diverged from the editor's base bytes while saving into the PDF. */
  readonly conflict = new Emitter<PdfWriteConflict>();
  /** A save failed (I/O error). */
  readonly failed = new Emitter<string>();
  /** The viewer sent the PDF with its annotations for Export Annotated Copy. */
  readonly exported = new Emitter<ArrayBuffer>();
  /** An annotation that is part of the PDF changed; only saving into the PDF keeps that. */
  readonly embeddedEdit = new Emitter<void>();
  private readonly save: AnnotationSave;
  private readonly store: AnnotationStore;
  /** Retry may re-export only the load whose in-place save failed. */
  private retryTarget: "file" | number = "file";
  /**
   * The bytes of a Keep mine that could not be written, until another save
   * ends or fails. A reload may replace the load they were made on before
   * Retry runs, and then they exist nowhere else.
   */
  private unwrittenKeep: UnwrittenKeep | undefined;

  constructor(
    fileUri: string,
    private readonly host: ViewerPanelHost,
    private readonly source: PdfSource,
    private readonly deps: {
      /** Which messages are about the bytes the viewer shows. */
      loads: Pick<
        ViewerLoads,
        | "current"
        | "isOpen"
        | "isCurrent"
        | "acceptsStoreSave"
        | "readingStore"
        | "storeRead"
      >;
      post: (message: HostMessage) => void;
      /** Reload the viewer after Keep mine wrote over a load that was replaced. */
      reload: () => Promise<void>;
    },
  ) {
    this.save = new AnnotationSave(fileUri, host.files, source, {
      isCurrentLoad: (load) => deps.loads.isCurrent(load),
      post: deps.post,
      error: (message) => host.error(message),
      conflict: (payload) => {
        // Hold the 150 ms watcher reload until Reload, Keep mine, or dismiss.
        source.deferChanges();
        this.conflict.fire(payload);
      },
      failed: (message, load) => this.fail(load, message),
      saved: (load, sha256) => {
        this.retryTarget = "file";
        this.unwrittenKeep = undefined;
        // No load follows this editor's own write: follow the new bytes here.
        if (deps.loads.isCurrent(load)) {
          this.store.watchFileOf(sha256);
        }
      },
    });
    this.store = new AnnotationStore(fileUri, host.files, {
      // Only a hash the viewer was given names a file: it is untrusted.
      accepts: (load, sha256) =>
        deps.loads.acceptsStoreSave(load, sha256) &&
        this.save.knows(load, sha256),
      error: (message) => host.error(message),
      failed: (message) => this.fail("file", message),
      refused: ({ load, sha256, save }) =>
        deps.post({ type: "annotationStoreFailed", load, sha256, save }),
      changed: (change) => this.storeChanged(change),
    });
  }

  /** Another editor of the PDF saved its annotations: show this viewer what the file holds, if it shows those bytes. */
  private storeChanged({
    sha256,
    revision,
    text,
    load = this.deps.loads.current,
    ...answer
  }: StoreChange): void {
    if (!this.save.knows(load, sha256)) {
      return;
    }
    this.deps.post({
      type: "annotationStoreChanged",
      load,
      sha256,
      revision,
      ...answer,
      text: text ?? null,
    });
  }

  /** The viewer is sent the bytes hashing to `sha256` as load `load`. */
  loaded(load: number, sha256: string): void {
    this.store.keepDrafts();
    this.save.loaded(load, sha256);
    this.store.watchFileOf(sha256);
    this.source.sent(sha256);
  }

  newViewer(): void {
    // Before the new page's load reads the file.
    this.store.keepDrafts();
    this.save.newViewer();
    this.source.newViewer();
  }

  /**
   * The text of the annotation file kept for these bytes, if any, read for
   * load `attempt`. A save made meanwhile would come too late for it.
   */
  async read(sha256: string, attempt: number): Promise<string | undefined> {
    this.deps.loads.readingStore(attempt, sha256);
    const text = await this.store.read(sha256);
    this.deps.loads.storeRead(attempt);
    return text;
  }

  /** Ask the viewer for the PDF with its annotations: to save into the open file, or for a copy. */
  write(to: "pdf" | "copy"): void {
    const load = this.deps.loads.current;
    if (to === "pdf") {
      if (!this.deps.loads.isOpen) {
        this.refuseWrite();
        return;
      }
      this.save.request(load);
    }
    this.deps.post({ type: "annotationWrite", load, to });
  }

  /**
   * A viewer with no PDF open (a damaged or locked file, or one still
   * opening) never answers a request for the PDF, so the hold the Save-into-PDF
   * confirm started would wait for it, and with it every automatic reload,
   * even the one that shows the repaired file.
   */
  private refuseWrite(): void {
    this.host.error(
      t(
        "This PDF is not open in the viewer, so its annotations cannot be saved into it yet.",
      ),
    );
    this.source.resumeChanges(true);
  }

  /**
   * Repeat the save that failed: into the PDF (the viewer exports it again) or
   * into the annotation file. A Keep mine whose load is gone writes the bytes
   * the reader kept: the viewer would export the file another program wrote.
   */
  retry(): void {
    if (this.retryTarget !== "file") {
      const kept = this.unwrittenKeep;
      if (kept && !this.deps.loads.isCurrent(kept.conflict.load)) {
        this.source.deferChanges();
        void this.keepMine(kept.conflict, () =>
          this.unwrittenKeep === kept ? kept : undefined,
        );
        return;
      }
      this.writeConfirmedLoad(this.retryTarget);
      return;
    }
    this.deps.post({ type: "annotationRetry", load: this.deps.loads.current });
  }

  async keepMine(
    conflict: PdfWriteConflict,
    pendingRetry?: () => UnwrittenKeep | undefined,
  ): Promise<void> {
    let result: KeepResult | undefined;
    try {
      result = await this.save.keepMine(conflict, pendingRetry);
      if (result === "conflict" || result === "discarded") {
        return;
      }
      // A failure ends in `fail`, which drops the bytes: keep them for Retry.
      this.unwrittenKeep = result === "written" ? undefined : result;
      // A watcher reload may already have replaced the load; show the kept
      // bytes. Not after a failed write: the file is still the other
      // program's, and the load that is on its way is what the viewer gets.
      if (result === "written" && !this.deps.loads.isCurrent(conflict.load)) {
        await this.deps.reload();
      }
    } finally {
      // The write replaced every change held until now. One held since is
      // another program's, newer than the kept bytes. After a failed write
      // the viewer stays as it is, so Retry still has the annotations.
      if (result !== "conflict") {
        this.source.resumeChanges(
          result === "written" || result === "discarded",
        );
      }
    }
  }

  /** The affirmative answer belongs to the load shown when the dialog opened. */
  openSaveConfirmation(): () => void {
    const load = this.deps.loads.current;
    this.source.deferChanges();
    return () => {
      if (!this.writeConfirmedLoad(load)) {
        this.dismissConflict();
      }
    };
  }

  private writeConfirmedLoad(load: number): boolean {
    if (this.deps.loads.current !== load) {
      this.host.error(
        t("The PDF changed. Save again to confirm the new version."),
      );
      return false;
    }
    this.write("pdf");
    return true;
  }

  /** The Reload / Keep mine dialog was dismissed: deliver a held disk reload, if any. */
  dismissConflict(): void {
    this.source.resumeChanges(true);
  }

  /**
   * The reader chose Reload: drop a held disk change without reloading (Reload
   * reads the file itself), and the bytes of a Keep mine that could not be
   * written, which the reader has now given up.
   */
  discardHeldReload(): void {
    this.unwrittenKeep = undefined;
    this.source.resumeChanges(false);
  }

  /** Apply an annotation message from the viewer. */
  async handle(message: AnnotationViewerMessage): Promise<void> {
    switch (message.type) {
      case "annotationSave":
        await this.save.save(message);
        return;
      case "annotationStoreSave":
        await this.store.save(message);
        return;
      case "annotationNoteDraft":
        this.store.holdDraft(message);
        return;
      case "annotationWriteFailed":
        // Only a request the reader made can fail: Retry writes the PDF again
        // without asking, so a failure the viewer made up must not select it.
        if (this.save.exportFailed(message.load)) {
          this.saveFailed(message, "pdf");
          this.source.resumeChanges(true);
        }
        return;
      case "annotationSaveFailed":
        this.saveFailed(message, "file");
        return;
      case "annotationExport":
        if (this.deps.loads.isCurrent(message.load)) {
          this.exported.fire(message.data);
        }
        return;
      case "annotationEmbeddedEdit":
        if (this.deps.loads.isCurrent(message.load)) {
          this.embeddedEdit.fire();
        }
        return;
    }
  }

  /** The viewer could not save, for the bytes it shows. */
  private saveFailed(
    { load, message }: { load: number; message: string },
    failure: "file" | "pdf",
  ): void {
    if (!this.deps.loads.isCurrent(load)) {
      return;
    }
    this.save.markFailed();
    this.host.error(t("Could not save PDF annotations: {0}", message));
    this.fail(failure === "pdf" ? load : "file", message);
  }

  private fail(target: "file" | number, message: string): void {
    this.retryTarget = target;
    this.unwrittenKeep = undefined;
    this.failed.fire(message);
  }

  dispose(): void {
    this.store.dispose();
    this.conflict.dispose();
    this.failed.dispose();
    this.exported.dispose();
    this.embeddedEdit.dispose();
  }
}
