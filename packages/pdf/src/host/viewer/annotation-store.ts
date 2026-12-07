import { t } from "@workshop/l10n";
import type { PdfAnnotationFiles, PdfFiles } from "../../shared/host";
import type { ViewerMessage } from "../../shared/messages";
import {
  applyAnnotationOps,
  annotationEntries,
  sameAnnotations,
} from "../../shared/annotation-merge";

/**
 * The editors whose annotation files one host's `PdfAnnotationFiles` keeps,
 * and the saves to each file (by its key: `PdfAnnotationFiles.key`, else the
 * PDF's hash, which names it) in the order they came: two editors of one PDF
 * never read, merge and write the same file at once.
 */
interface SharedFiles {
  readonly stores: Set<AnnotationStore>;
  readonly queues: Map<string, Promise<void>>;
  /**
   * By key, for watched files only: the text this host last read from the
   * file or wrote to it. A watcher event that finds anything else is a
   * write from outside this host (another VS Code window).
   */
  readonly known: Map<string, string | undefined>;
}

const shared = new WeakMap<PdfAnnotationFiles, SharedFiles>();

type Save = Extract<ViewerMessage, { type: "annotationStoreSave" }>;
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
    found = { stores: new Set(), queues: new Map(), known: new Map() };
    shared.set(files, found);
  }
  return found;
}

function enqueue<T>(
  files: SharedFiles,
  key: string,
  run: () => Promise<T>,
): Promise<T> {
  const next = (files.queues.get(key) ?? Promise.resolve()).then(run);
  const settled = next.then(
    () => undefined,
    () => undefined,
  );
  files.queues.set(key, settled);
  void settled.then(() => {
    if (files.queues.get(key) === settled) {
      files.queues.delete(key);
    }
  });
  return next;
}

/**
 * The file of Lumiere's own annotations for the open PDF, named by the hash of
 * the bytes the viewer made them on (`annotation-store`), so annotating never
 * writes the PDF.
 *
 * Each writer names the annotations it edited. A per-file queue serializes
 * saves in this host; conditional replacement detects writes from other hosts.
 */
export class AnnotationStore {
  private toldUnsupported = false;
  private readonly legacy = new Map<string, string>();
  private readonly shared: SharedFiles | undefined;
  private revision = 0;
  /** The file of the bytes the viewer was last given, watched for other windows' saves. */
  private watched: { key: string; stop: () => void } | undefined;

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
    this.shared = files.annotations && sharedFiles(files.annotations);
    this.shared?.stores.add(this);
  }

  /** The file's text for the PDF with these bytes; undefined when there is none or it cannot be read. */
  async read(sha256: string): Promise<string | undefined> {
    const store = this.files.annotations;
    const files = this.shared;
    if (!store || !files) {
      return undefined;
    }
    const key = this.keyOf(sha256);
    try {
      // After the saves before it: the viewer gets the file they wrote.
      const text = await enqueue(files, key, async () => {
        const found = await store.read(this.fileUri, sha256);
        if (store.watch) {
          files.known.set(key, found);
        }
        return found;
      });
      if (text && isLegacy(text)) {
        this.legacy.set(sha256, text);
      }
      return text;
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
    if (this.files.annotations && this.shared) {
      this.watch(this.files.annotations, sha256);
    }
  }

  /** Decided when the message arrives: a reload may start before its turn. */
  save(
    message: Extract<ViewerMessage, { type: "annotationStoreSave" }>,
  ): Promise<void> {
    if (!this.deps.accepts(message.load, message.sha256)) {
      this.deps.error(
        t("The PDF load changed before the annotations could be saved."),
      );
      this.deps.refused(message);
      return Promise.resolve();
    }
    const store = this.files.annotations;
    if (!store || !this.shared) {
      this.tellUnsupported();
      this.deps.refused(message);
      return Promise.resolve();
    }
    return enqueue(this.shared, this.keyOf(message.sha256), () =>
      this.saveNow(store, message),
    );
  }

  dispose(): void {
    this.unwatch();
    this.shared?.stores.delete(this);
  }

  private keyOf(sha256: string): string {
    try {
      return this.files.annotations?.key?.(this.fileUri, sha256) ?? sha256;
    } catch {
      // The read or write that follows fails the same way, and says why.
      return sha256;
    }
  }

  private async saveNow(
    store: PdfAnnotationFiles,
    message: Save,
  ): Promise<void> {
    const { sha256, save } = message;
    const key = this.keyOf(sha256);
    try {
      for (let attempt = 0; attempt < 16; attempt++) {
        const disk = await store.read(this.fileUri, sha256);
        const next = this.applyEdits(disk, message);
        const changed = !sameAnnotations(disk, next);
        const written = changed ? next : disk;
        if (
          changed &&
          !(await this.replace(store, message, { disk, written }))
        ) {
          continue;
        }
        this.notifyPeers(key, sha256, { disk, written });
        this.deps.changed({
          sha256,
          load: message.load,
          revision: ++this.revision,
          text: written,
          save,
        });
        this.legacy.delete(sha256);
        return;
      }
      throw new Error(
        t("The annotation file changed during every save attempt."),
      );
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.deps.error(t("Could not save PDF annotations: {0}", text));
      this.deps.failed(text);
      this.deps.refused(message);
    }
  }

  private applyEdits(
    disk: string | undefined,
    message: Save,
  ): string | undefined {
    // The engine resolves legacy placeholder pages when it imports the file.
    // Only its first write, against the exact legacy text it read, may migrate it.
    if (
      message.migrate &&
      disk !== undefined &&
      this.legacy.get(message.sha256) === disk
    ) {
      const migrated = message.text ?? undefined;
      const entries = annotationEntries(migrated);
      if (entries && message.upsert.every((id) => entries.has(id))) {
        return migrated;
      }
    }
    return applyAnnotationOps(disk, message);
  }

  private notifyPeers(
    key: string,
    sha256: string,
    change: { disk: string | undefined; written: string | undefined },
  ): void {
    const known = this.shared?.known;
    const missed = known?.has(key) && known.get(key) !== change.disk;
    if (known?.has(key)) {
      known.set(key, change.written);
    }
    if (change.disk !== change.written || missed) {
      this.tell(key, sha256, change.written);
    }
  }

  private async replace(
    store: PdfAnnotationFiles,
    message: Save,
    change: { disk: string | undefined; written: string | undefined },
  ): Promise<boolean> {
    if (store.replace) {
      return store.replace(this.fileUri, message.sha256, change);
    }
    if ((await store.read(this.fileUri, message.sha256)) !== change.disk) {
      return false;
    }
    await store.write(this.fileUri, message.sha256, change.written);
    return true;
  }

  private tell(
    key: string,
    sha256: string,
    text: string | undefined,
    includeSelf = false,
  ): void {
    for (const other of this.shared?.stores ?? []) {
      if ((includeSelf || other !== this) && other.keyOf(sha256) === key) {
        other.deps.changed({ sha256, revision: ++other.revision, text });
      }
    }
  }

  /** Watch the file kept for `sha256`, and stop watching the one before. */
  private watch(store: PdfAnnotationFiles, sha256: string): void {
    const key = this.keyOf(sha256);
    if (!store.watch || this.watched?.key === key) {
      return;
    }
    this.unwatch();
    const stop = store.watch(this.fileUri, sha256, () => {
      void this.changedOnDisk(store, sha256, key);
    });
    this.watched = { key, stop };
  }

  private unwatch(): void {
    const watched = this.watched;
    if (!watched) {
      return;
    }
    this.watched = undefined;
    watched.stop();
    const isStillWatched = [...(this.shared?.stores ?? [])].some(
      (other) => other.watched?.key === watched.key,
    );
    if (!isStillWatched) {
      this.shared?.known.delete(watched.key);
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
    if (!files) {
      return Promise.resolve();
    }
    return enqueue(files, key, async () => {
      if (this.watched?.key !== key) {
        return;
      }
      const text = await store.read(this.fileUri, sha256);
      if (files.known.has(key) && files.known.get(key) === text) {
        return;
      }
      files.known.set(key, text);
      this.tell(key, sha256, text, true);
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

  private tellUnsupported(): void {
    if (!this.toldUnsupported) {
      this.toldUnsupported = true;
      this.deps.error(
        t(
          "Annotations on this PDF are not kept after it closes: this host has nowhere to store them.",
        ),
      );
    }
  }
}

function isLegacy(text: string): boolean {
  try {
    const value = JSON.parse(text);
    return value?.version === 1 && Array.isArray(value.annotations);
  } catch {
    return false;
  }
}
