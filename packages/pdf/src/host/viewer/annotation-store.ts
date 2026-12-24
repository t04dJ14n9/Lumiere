import { t } from "@workshop/l10n";
import type { PdfAnnotationFiles, PdfFiles } from "../../shared/host";
import type { ViewerMessage } from "../../shared/messages";
import {
  applyAnnotationOps,
  sameAnnotations,
  withAnnotationNote,
} from "../../shared/annotation-merge";
import {
  joinWrite,
  queueOn,
  WatchedFile,
  type WaitingWrite,
} from "./sidecar-persistence";

/**
 * The editors whose annotation files one host's `PdfAnnotationFiles` keeps,
 * and the saves to each file (by `PdfAnnotationFiles.key`) in the order they
 * came: two editors of one PDF never read, merge and write the same file at
 * once.
 */
interface SharedFiles {
  readonly stores: Set<AnnotationStore>;
  readonly queues: Map<string, Promise<void>>;
  /** By key: the write that has not had its turn yet. */
  readonly waiting: Map<string, WaitingWrite<QueuedEdit>>;
  /**
   * By key: the text this host last read from the file or wrote to it. A
   * watcher event that finds anything else is a write from outside this host
   * (another VS Code window).
   */
  readonly known: Map<string, string | undefined>;
}

const shared = new WeakMap<PdfAnnotationFiles, SharedFiles>();

type Save = Extract<ViewerMessage, { type: "annotationStoreSave" }>;
type Draft = Extract<ViewerMessage, { type: "annotationNoteDraft" }>;
/** One editor's edit of an annotation file, waiting to be written. */
interface QueuedEdit {
  store: AnnotationStore;
  sha256: string;
  apply: (disk: string | undefined) => string | undefined;
  /** The save to answer; none for a note a page left behind. */
  save?: Save;
}
/** What another editor's save left in the file kept for `sha256`. */
export interface StoreChange {
  sha256: string;
  revision: number;
  load?: number;
  save?: number;
  text: string | undefined;
}

function sharedFiles(files: PdfAnnotationFiles): SharedFiles {
  let found = shared.get(files);
  if (!found) {
    found = {
      stores: new Set(),
      queues: new Map(),
      waiting: new Map(),
      known: new Map(),
    };
    shared.set(files, found);
  }
  return found;
}

/**
 * Resolves once every write to these files that was asked for has ended: the
 * extension host must not exit before what closed editors sent is on disk.
 */
export function annotationWritesEnded(
  files: PdfAnnotationFiles,
): Promise<unknown> {
  return Promise.all([...(shared.get(files)?.queues.values() ?? [])]);
}

/**
 * The file of VSCodian's own annotations for the open PDF, named by the hash of
 * the bytes the viewer made them on (`annotation-store`), so annotating never
 * writes the PDF.
 *
 * Each writer names the annotations it edited. A per-file queue serializes
 * writes in this host, and the saves that wait for one are written together;
 * conditional replacement detects writes from other hosts.
 */
export class AnnotationStore {
  private readonly shared: SharedFiles;
  private revision = 0;
  /** Notes being typed in this editor's page, by annotation: written if it goes. */
  private readonly drafts = new Map<string, { sha256: string; text: string }>();
  /** The file of the bytes the viewer was last given, watched for other windows' saves. */
  private readonly watched = new WatchedFile();

  constructor(
    private readonly fileUri: string,
    private readonly files: PdfFiles,
    private readonly deps: {
      /** Whether a save about these bytes of this load may be written. */
      accepts: (load: number, sha256: string) => boolean;
      error: (message: string) => void;
      failed: (message: string) => void;
      refused: (message: Save) => void;
      /** Another editor changed the file kept for these bytes; it now holds `text`. */
      changed: (change: StoreChange) => void;
    },
  ) {
    this.shared = sharedFiles(files.annotations);
    this.shared.stores.add(this);
  }

  /** The file's text for the PDF with these bytes; undefined when there is none or it cannot be read. */
  async read(sha256: string): Promise<string | undefined> {
    const store = this.files.annotations;
    const files = this.shared;
    const key = this.keyOf(sha256);
    try {
      // After the saves before it: the viewer gets the file they wrote.
      return await queueOn(files.queues, key, async () => {
        const found = await store.read(this.fileUri, sha256);
        files.known.set(key, found);
        return found;
      });
    } catch (error) {
      this.deps.error(
        t(
          "Could not read the annotations of {0}: {1}",
          this.files.displayPath(this.fileUri),
          String(error),
        ),
      );
      return undefined;
    }
  }

  /**
   * The viewer is sent the bytes hashing to `sha256`: watch the file kept for
   * them. Not when it is read: a load that a newer one replaced reads too, and
   * must not move the watch off the bytes the viewer shows.
   */
  watchFileOf(sha256: string): void {
    this.watch(this.files.annotations, sha256);
  }

  /** Decided when the message arrives: a reload may start before its turn. */
  save(message: Save): Promise<void> {
    if (!this.deps.accepts(message.load, message.sha256)) {
      this.deps.error(
        t("The PDF load changed before the annotations could be saved."),
      );
      this.deps.refused(message);
      return Promise.resolve();
    }
    // The save has these annotations as the page has them now.
    for (const id of [...message.upsert, ...message.remove]) {
      this.drafts.delete(id);
    }
    return this.write({
      store: this,
      sha256: message.sha256,
      apply: (disk) => applyAnnotationOps(disk, message),
      save: message,
    });
  }

  holdDraft({ load, sha256, id, text }: Draft): void {
    if (!this.deps.accepts(load, sha256)) {
      return;
    }
    if (text === null) {
      this.drafts.delete(id);
    } else {
      this.drafts.set(id, { sha256, text });
    }
  }

  /** The page that typed them is gone: no save will bring these notes. */
  keepDrafts(): void {
    for (const [id, { sha256, text }] of this.drafts) {
      void this.write({
        store: this,
        sha256,
        apply: (disk) => withAnnotationNote(disk, id, text),
      });
    }
    this.drafts.clear();
  }

  dispose(): void {
    this.keepDrafts();
    this.unwatch();
    this.shared.stores.delete(this);
  }

  private keyOf(sha256: string): string {
    try {
      return this.files.annotations.key(this.fileUri, sha256);
    } catch {
      // The read or write that follows fails the same way, and says why.
      return sha256;
    }
  }

  private write(edit: QueuedEdit): Promise<void> {
    const key = this.keyOf(edit.sha256);
    return joinWrite(this.shared, key, edit, (batch) =>
      this.writeTogether(key, batch),
    );
  }

  /**
   * Write `batch` to the file kept under `key`, and answer each. A failed
   * write is tried again with the edits that came while it ran, in their
   * order; with none, every edit is refused.
   */
  private async writeTogether(key: string, batch: QueuedEdit[]): Promise<void> {
    // Empty when the failed write before this one took them.
    while (batch.length > 0) {
      try {
        const written = await this.replaceWith(batch);
        this.answer(key, batch, written);
        return;
      } catch (error) {
        const later = this.shared.waiting.get(key)?.batch.splice(0) ?? [];
        if (later.length === 0) {
          this.refuse(batch, error);
          return;
        }
        batch.push(...later);
      }
    }
  }

  /** Merge `batch` into their one file; what it held before and holds now. */
  private async replaceWith(
    batch: readonly QueuedEdit[],
  ): Promise<{ disk: string | undefined; written: string | undefined }> {
    const store = this.files.annotations;
    const sha256 = batch[0]!.sha256;
    for (let attempt = 0; attempt < 16; attempt++) {
      const disk = await store.read(this.fileUri, sha256);
      const next = batch.reduce((text, edit) => edit.apply(text), disk);
      if (sameAnnotations(disk, next)) {
        return { disk, written: disk };
      }
      if (await store.replace(this.fileUri, sha256, { disk, written: next })) {
        return { disk, written: next };
      }
    }
    throw new Error(
      t("The annotation file changed during every save attempt."),
    );
  }

  private answer(
    key: string,
    batch: readonly QueuedEdit[],
    result: { disk: string | undefined; written: string | undefined },
  ): void {
    const { sha256 } = batch[0]!;
    const answered = batch.filter((edit) => edit.save);
    this.notifyPeers(key, sha256, {
      ...result,
      writers: new Set(answered.map((edit) => edit.store)),
    });
    for (const { store, save } of answered) {
      store.deps.changed({
        sha256,
        load: save!.load,
        revision: ++store.revision,
        text: result.written,
        save: save!.save,
      });
    }
  }

  private refuse(batch: readonly QueuedEdit[], error: unknown): void {
    const text = error instanceof Error ? error.message : String(error);
    for (const store of new Set(batch.map((edit) => edit.store))) {
      store.deps.error(t("Could not save PDF annotations: {0}", text));
      store.deps.failed(text);
    }
    for (const { store, save } of batch) {
      if (save) {
        store.deps.refused(save);
      }
    }
  }

  /** Tell the other editors of the file what `writers`' write left in it. */
  private notifyPeers(
    key: string,
    sha256: string,
    change: {
      disk: string | undefined;
      written: string | undefined;
      writers: ReadonlySet<AnnotationStore>;
    },
  ): void {
    const known = this.shared.known;
    const missed = known.has(key) && known.get(key) !== change.disk;
    if (known.has(key)) {
      known.set(key, change.written);
    }
    if (change.disk !== change.written || missed) {
      this.tell(key, { sha256, text: change.written }, change.writers);
    }
  }

  private tell(
    key: string,
    { sha256, text }: { sha256: string; text: string | undefined },
    except: ReadonlySet<AnnotationStore> = new Set(),
  ): void {
    for (const other of this.shared.stores) {
      if (!except.has(other) && other.keyOf(sha256) === key) {
        other.deps.changed({ sha256, revision: ++other.revision, text });
      }
    }
  }

  /** Watch the file kept for `sha256`, and stop watching the one before. */
  private watch(store: PdfAnnotationFiles, sha256: string): void {
    const key = this.keyOf(sha256);
    if (this.watched.key === key) {
      return;
    }
    this.unwatch();
    const stop = store.watch(this.fileUri, sha256, () => {
      void this.changedOnDisk(store, sha256, key);
    });
    this.watched.hold(key, stop);
  }

  private unwatch(): void {
    const left = this.watched.release();
    if (left === undefined) {
      return;
    }
    const isStillWatched = [...this.shared.stores].some(
      (other) => other.watched.key === left,
    );
    if (!isStillWatched) {
      this.shared.known.delete(left);
    }
  }

  /**
   * The watcher says the file may have changed. In the queue, after this
   * host's own saves: a file as one of them left it is no news. Another
   * window's write is sent to every editor of the file here, and each
   * viewer merges it with what it has not saved yet (`showStoreFile`).
   */
  private changedOnDisk(
    store: PdfAnnotationFiles,
    sha256: string,
    key: string,
  ): Promise<void> {
    const files = this.shared;
    return queueOn(files.queues, key, async () => {
      if (this.watched.key !== key) {
        return;
      }
      const text = await store.read(this.fileUri, sha256);
      if (files.known.has(key) && files.known.get(key) === text) {
        return;
      }
      files.known.set(key, text);
      this.tell(key, { sha256, text });
    }).catch((error: unknown) => {
      // The next save reads and merges the file again; nothing is lost.
      this.deps.error(
        t(
          "Could not read the annotations another window saved: {0}",
          String(error),
        ),
      );
    });
  }
}
