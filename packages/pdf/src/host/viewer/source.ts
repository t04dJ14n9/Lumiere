import type { PdfFiles } from "../../shared/host";
import {
  sharedPdfFile,
  type FileRead,
  type PdfBytes,
  type SharedPdfFile,
} from "./shared-file";

export { MAX_PDF_BYTES, type PdfBytes } from "./shared-file";

export interface SourceEvents {
  /** The file changed on disk and has settled. */
  changed(): void;
  /** A read failed; the message says which file and why. */
  failed(message: string): void;
}

/**
 * The PDF file behind one editor: reads it, hashes it, and watches it for
 * changes, through the file every editor of it in this host shares
 * (`shared-file.ts`): one watcher, and one read and hash per change.
 *
 * Invariant: `sha256` is the hash of the bytes most recently handed to the
 * viewer (`sent`), not of the latest read: a read can be dropped before it is
 * sent. A slow read never replaces a newer one (each read has a generation;
 * only the latest may finish).
 */
export class PdfSource {
  sha256: string | undefined;
  private expectedWrite: string | undefined;
  private generation = 0;
  /** What a watched change read, for the reload it starts. */
  private changedBytes: PdfBytes | undefined;
  /**
   * Holds of `deferChanges` still in effect: the Save-into-PDF conflict
   * dialog uses this so the 150 ms watcher does not reload under it.
   */
  private deferred = 0;
  /** A watched change arrived during a hold and has not been delivered. */
  private heldChange = false;
  /**
   * This editor's write: under way from `expectWrite` to `acceptWrite` or
   * `writeFailed`, then until the watcher has told of the rename (`echo`).
   * A change read in either may predate the rename.
   */
  private write: "idle" | "under way" | "echo" = "idle";
  /** A change was read while the write was under way, and is not yet judged. */
  private changedWhileWriting = false;
  private readonly file: SharedPdfFile;
  private readonly unsubscribe: () => void;
  private disposed = false;

  constructor(
    readonly uri: string,
    private readonly files: PdfFiles,
    private readonly events: SourceEvents,
  ) {
    this.file = sharedPdfFile(files, uri);
    this.unsubscribe = this.file.subscribe((read) =>
      this.onWatchedChange(read),
    );
  }

  /**
   * This editor is about to write the file. A change held until now is one
   * the write replaces, and must not be shown over it; one that arrives
   * during the write is another program's, newer than these bytes.
   */
  expectWrite(sha256: string): void {
    this.expectedWrite = sha256;
    this.changedBytes = undefined;
    this.heldChange = false;
    this.write = "under way";
    this.changedWhileWriting = false;
  }

  /**
   * The file's hash on disk now; undefined when this host cannot hash
   * files. Rejects when the file cannot be read.
   */
  async diskHash(): Promise<string | undefined> {
    if (!this.files.hash) {
      return undefined;
    }
    // A watch event invalidates a snapshot even before its debounced read.
    // Recheck once (a touch need not conflict); never trust a moving target.
    for (let attempt = 0; attempt < 2; attempt++) {
      const version = this.file.changeVersion;
      const hash = await this.files.hash(this.uri);
      if (version === this.file.changeVersion) {
        return hash;
      }
    }
    throw new Error("The PDF kept changing during the disk hash check.");
  }

  acceptWrite(sha256: string): void {
    this.file.invalidateRead();
    this.sha256 = sha256;
    this.expectedWrite = sha256;
    this.endWrite("echo");
  }

  /** The write `expectWrite` announced did not happen. */
  writeFailed(): void {
    this.expectedWrite = undefined;
    this.endWrite("idle");
  }

  private endWrite(next: "idle" | "echo"): void {
    this.write = next;
    if (this.changedWhileWriting) {
      this.changedWhileWriting = false;
      void this.judgeChange();
    }
  }

  /**
   * A change read during this editor's write, or before the watcher told of
   * its rename, may be the file as it was before the rename: another
   * program's bytes, read slowly across it. The rename's own notification
   * matches the bytes written and is dropped, so showing that read would leave
   * the viewer on the overwritten file. The file as it is now decides.
   */
  private async judgeChange(): Promise<void> {
    let disk: string | undefined;
    try {
      disk = await this.diskHash();
    } catch {
      // Unreadable: the reload reads again and says why.
    }
    if (this.disposed) {
      return;
    }
    if (this.write === "under way") {
      // Another write began meanwhile: judge after it.
      this.changedWhileWriting = true;
      return;
    }
    if (
      disk !== undefined &&
      (disk === this.expectedWrite || disk === this.sha256)
    ) {
      return;
    }
    this.deliverChange();
  }

  /**
   * Hold automatic reloads until `resumeChanges`. The Save-into-PDF confirm
   * and the conflict dialog share one hold, so a second call does not stack.
   */
  deferChanges(): void {
    if (this.deferred === 0) {
      this.deferred = 1;
    }
  }

  /** The watcher found a replacement but has not reloaded the viewer yet. */
  get hasHeldChange(): boolean {
    return this.heldChange;
  }

  /**
   * Release one `deferChanges` hold. When `deliver` is true and a change
   * arrived during the hold, notify the editor so it can reload.
   */
  resumeChanges(deliver: boolean): void {
    if (this.deferred > 0) {
      this.deferred--;
    }
    if (this.deferred > 0) {
      return;
    }
    const held = this.heldChange;
    this.heldChange = false;
    if (held && deliver) {
      this.events.changed();
    }
  }

  /** Start a new read; resolves `undefined` if a newer read started meanwhile or it failed. */
  async read(): Promise<PdfBytes | undefined> {
    const generation = ++this.generation;
    const ready = this.changedBytes;
    this.changedBytes = undefined;
    if (ready) {
      // This read shows the change: there is nothing held to deliver.
      this.heldChange = false;
      return ready;
    }
    const read = await this.file.read();
    if ("error" in read) {
      if (!this.disposed) {
        this.events.failed(read.error);
      }
      return undefined;
    }
    if (generation !== this.generation) {
      return undefined;
    }
    return read.bytes;
  }

  /** The viewer is sent the bytes hashing to `sha256`: they are what it has now. */
  sent(sha256: string): void {
    this.sha256 = sha256;
    // Other bytes on screen end the write's echo, so a later return to the
    // written bytes is news.
    if (sha256 !== this.expectedWrite) {
      this.expectedWrite = undefined;
    }
  }

  /** An unchanged file still has to be delivered to a page that never received it. */
  newViewer(): void {
    this.sha256 = undefined;
    this.expectedWrite = undefined;
  }

  dispose(): void {
    // A read in flight finishes into a stale generation and is dropped.
    this.disposed = true;
    this.generation++;
    this.changedBytes = undefined;
    this.unsubscribe();
  }

  /**
   * The file changed on disk and was read once for every editor of it: hand
   * those bytes to the reload (`read`) rather than reading the file again.
   */
  private onWatchedChange(read: FileRead): void {
    // Unreadable (deleted, locked): the reload reads again and says why.
    if ("bytes" in read) {
      const { sha256 } = read.bytes;
      // Keep expectedWrite: atomic rename often fires create+change, and
      // clearing after the first event lets the second reload the viewer
      // (wiping EmbedPDF History so Undo Annotation no-ops). Bytes the
      // viewer already has (a touch, a sync) need no reload either.
      if (sha256 === this.expectedWrite || sha256 === this.sha256) {
        if (sha256 === this.expectedWrite) {
          this.write = "idle";
        }
        this.sha256 = sha256;
        // The file is the viewer's bytes again: a change held until now no
        // longer stands, and its bytes must not be shown over these.
        this.changedBytes = undefined;
        this.heldChange = false;
        return;
      }
      if (this.write === "under way") {
        this.changedWhileWriting = true;
        return;
      }
      if (this.write === "echo") {
        void this.judgeChange();
        return;
      }
      this.changedBytes = read.bytes;
    }
    this.deliverChange();
  }

  /** A change on disk stands: reload now, or when the hold ends. */
  private deliverChange(): void {
    if (this.deferred > 0) {
      this.heldChange = true;
      return;
    }
    this.events.changed();
  }
}
