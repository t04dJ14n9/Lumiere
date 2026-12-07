import { t } from "@workshop/l10n";
import type { PdfAnnotationFiles, PdfFiles } from "../../shared/host";
import type { ViewerMessage } from "../../shared/messages";
import {
  mergeAnnotationFile,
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

/** Files sent to a viewer that it has not said it shows; older ones are forgotten. */
const MAX_UNANSWERED = 16;

/** What another editor's save left in the file kept for `sha256`. */
export interface StoreChange {
  sha256: string;
  revision: number;
  text: string | undefined;
}

/** The file kept for `sha256` holds what save number `save` of load `load` sent. */
export interface StoreSaved {
  load: number;
  sha256: string;
  save: number;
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
 * The same PDF can be open in two editors, each sending every annotation it
 * shows. A save is therefore merged into the file by annotation
 * (`annotation-merge`), against what this editor last had from the host
 * (`base`): so a mark made or deleted in one editor is never undone by the
 * other's save. The other editors of the file in this host are then sent
 * what it holds. An editor in another window has its own host: the file's
 * watcher tells it, and it is sent the file the same way.
 */
export class AnnotationStore {
  private toldUnsupported = false;
  /** By hash: the file's text as this editor's viewer last had it from the host. */
  private readonly base = new Map<string, string | undefined>();
  private readonly shared: SharedFiles | undefined;
  /**
   * Files sent to the viewer after another editor's save, by revision, until
   * it shows them (`shown`): the file, and this editor's base when it was
   * sent, with the files shown since (`shown` brings it up to date) as the
   * base the viewer shows it from. A file the viewer never answers, because
   * it failed to show it, is skipped by the ones after it.
   */
  private readonly sent = new Map<
    number,
    { sha256: string; text: string | undefined; base: string | undefined }
  >();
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
      /** Another editor changed the file kept for these bytes; it now holds `text`. */
      changed: (change: StoreChange) => void;
      /** This editor's save was kept: its viewer takes what it sent as its base. */
      saved: (saved: StoreSaved) => void;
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
      this.startFrom(sha256, text);
      return text;
    } catch (error) {
      // The viewer gets no annotations, so nothing is its to delete: its saves
      // only add, and the file's own stay.
      this.startFrom(sha256, undefined);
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

  /** The viewer starts from `text` as the file for `sha256`. Files sent to it before are never shown. */
  private startFrom(sha256: string, text: string | undefined): void {
    this.base.set(sha256, text);
    this.dropSent(sha256);
  }

  private dropSent(sha256: string): void {
    for (const [revision, sent] of this.sent) {
      if (sent.sha256 === sha256) {
        this.sent.delete(revision);
      }
    }
  }

  /**
   * The viewer is sent the bytes hashing to `sha256`: the bases kept for the
   * bytes it showed before are of no use any more. Dropped in the queue of
   * each file, after the saves already accepted for it, which are merged
   * against its base.
   */
  forgetOthers(sha256: string): void {
    const files = this.shared;
    for (const other of this.base.keys()) {
      if (files && other !== sha256) {
        void enqueue(files, this.keyOf(other), async () => {
          this.base.delete(other);
          this.dropSent(other);
        });
      }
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
      return Promise.resolve();
    }
    const store = this.files.annotations;
    if (!store || !this.shared) {
      this.tellUnsupported();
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
    message: Extract<ViewerMessage, { type: "annotationStoreSave" }>,
  ): Promise<void> {
    const { sha256, load, save } = message;
    const mine = message.text ?? undefined;
    const key = this.keyOf(sha256);
    let disk: string | undefined;
    let written: string | undefined;
    try {
      disk = await store.read(this.fileUri, sha256);
      const merged = mergeAnnotationFile(disk, this.base.get(sha256), mine);
      // Nothing of this editor's to add: writing would only put back what
      // was read, over whatever another window wrote since (a viewer saves
      // again after showing another window's marks).
      written = sameAnnotations(merged, disk) ? disk : merged;
      if (written !== disk) {
        await store.write(this.fileUri, sha256, written);
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      this.deps.error(t("Could not save PDF annotations: {0}", text));
      this.deps.failed(text);
      return;
    }
    this.base.set(sha256, mine);
    // Before the returns below: a save that adds nothing was kept all the
    // same. And before `tell`, which may send this editor the file as well:
    // its viewer must take its own save first.
    this.deps.saved({ load, sha256, save });
    const known = this.shared?.known;
    // Another window wrote the file since this host last saw it, and its
    // watcher has not said so yet: this viewer has not seen that either.
    const isNewToAll = known?.has(key) === true && known.get(key) !== disk;
    if (known?.has(key)) {
      known.set(key, written);
    }
    // Nothing changed for the others: telling them would only echo.
    if (written === disk && !isNewToAll) {
      return;
    }
    this.tell(key, sha256, written, isNewToAll ? undefined : this);
  }

  /** Send the editors of the file `key` what it holds now, except `except`. */
  private tell(
    key: string,
    sha256: string,
    text: string | undefined,
    except?: AnnotationStore,
  ): void {
    for (const other of this.shared?.stores ?? []) {
      if (other !== except && other.keyOf(sha256) === key) {
        other.savedElsewhere(sha256, text);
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
      this.tell(key, sha256, text);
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

  /**
   * The viewer shows what `revision` sent it. Its base becomes that file with
   * this viewer's own changes put back: what it saved since the file was sent
   * against the base the file was sent with (`sent.base`). One it kept as it
   * had changed it stays so, and one it had not changed takes the file's
   * version, or goes with the file's deletion, so its next save neither undoes
   * the file nor repeats the base. The viewer takes the same step with the
   * same two bases (`StoreSession.showStoreFile`). In the queue: a save it sent
   * before showing the file is merged against the base it was made on.
   */
  shown(
    message: Extract<ViewerMessage, { type: "annotationStoreShown" }>,
  ): Promise<void> {
    const sent = this.sent.get(message.revision);
    if (
      !this.shared ||
      sent?.sha256 !== message.sha256 ||
      !this.deps.accepts(message.load, message.sha256)
    ) {
      return Promise.resolve();
    }
    return enqueue(this.shared, this.keyOf(message.sha256), async () => {
      // Answered twice, or forgotten since.
      if (this.sent.get(message.revision) !== sent) {
        return;
      }
      for (const [revision, other] of this.sent) {
        if (revision <= message.revision) {
          this.sent.delete(revision);
        } else if (other.sha256 === message.sha256) {
          // Shown from the base this file leaves, if shown at all: a file the
          // viewer failed to show is not folded into those after it.
          other.base = mergeAnnotationFile(sent.text, sent.base, other.base);
        }
      }
      this.base.set(
        message.sha256,
        mergeAnnotationFile(
          sent.text,
          sent.base,
          this.base.get(message.sha256),
        ),
      );
    });
  }

  /**
   * Another editor saved the file kept for `sha256`. The base changes only
   * when this viewer says it shows the new file (`shown`): a save it sends
   * before then must not delete what it has not seen.
   */
  private savedElsewhere(sha256: string, text: string | undefined): void {
    if (!this.base.has(sha256)) {
      return;
    }
    const revision = ++this.revision;
    this.sent.set(revision, { sha256, text, base: this.base.get(sha256) });
    // Only the latest few can still be answered: a viewer answers in order.
    for (const old of this.sent.keys()) {
      if (old <= revision - MAX_UNANSWERED) {
        this.sent.delete(old);
      }
    }
    this.deps.changed({ sha256, revision, text });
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
