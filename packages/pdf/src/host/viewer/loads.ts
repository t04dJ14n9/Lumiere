/**
 * Which load of the PDF the viewer has. Each `load` message carries a number
 * (1, 2, 3…); a message about another number, or one that arrives while new
 * bytes are on their way, is about bytes the viewer no longer shows.
 */
export class ViewerLoads {
  /** The number of the last `load` sent; 0 before the first. */
  current = 0;
  private lastSent = 0;
  /** New bytes are being read for the viewer. */
  loading = false;
  /** Counts loads begun: only the newest may end the loading state. */
  private attempts = 0;
  /** Loads begun and not yet sent, abandoned or dropped, oldest first. */
  private readonly pending = new Set<number>();
  /** Attempts whose read gave no bytes: they do not supersede an older load that read. */
  private readonly failed = new Set<number>();
  /** Attempts that replace every older load, whether or not they read: see `begin`. */
  private readonly replacing = new Set<number>();
  /** The load whose viewer reported a view of its PDF: the host's one sign that it opened. */
  private viewedLoad: number | undefined;
  /** Attempts reading the annotation store for the bytes they will send. */
  private readonly storeReading = new Map<number, string>();

  /**
   * A load starts reading the file; returns its attempt for `abandon`. With
   * `replacesOlder` it is the load that shows what the editor itself wrote
   * (Keep mine): every older one read the file before that and never sends,
   * even if this one then fails.
   */
  begin(replacesOlder = false): number {
    const attempt = ++this.attempts;
    if (replacesOlder) {
      this.replacing.add(attempt);
      this.pending.clear();
    }
    this.pending.add(attempt);
    this.loading = true;
    return attempt;
  }

  /** The number the bytes about to be sent go under. */
  next(): number {
    this.current = ++this.lastSent;
    return this.current;
  }

  /** The new page has no PDF, even if its first read fails. Never reuse an old load ID. */
  newViewer(): void {
    this.current = 0;
    this.viewedLoad = undefined;
  }

  /** Whether `attempt` is still the load that should send bytes: no newer one has read. */
  isLatest(attempt: number): boolean {
    for (let newer = attempt + 1; newer <= this.attempts; newer++) {
      if (!this.failed.has(newer)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Finish a superseded attempt so it does not send bytes. True if it may
   * still go on to `next()`; the older loads still reading then never send,
   * so they no longer keep the viewer loading.
   */
  claim(attempt: number): boolean {
    if (!this.isLatest(attempt)) {
      this.pending.delete(attempt);
      this.loading = this.pending.size > 0;
      return false;
    }
    for (const older of this.pending) {
      if (older < attempt) {
        this.pending.delete(older);
      }
    }
    // Every attempt up to this one is now decided: a later one blocks the rest.
    this.failed.clear();
    this.replacing.clear();
    return true;
  }

  /** The viewer has been sent the new bytes; newer ones may still be on their way. */
  finished(): void {
    for (const oldest of this.pending) {
      this.pending.delete(oldest);
      break;
    }
    this.loading = this.pending.size > 0;
  }

  /**
   * The read of `attempt` gave no bytes. A newer load ends the loading
   * itself; a failed read sent nothing, so the viewer still has the current
   * load's bytes and goes on with them. Returns whether it does. Not while
   * an older load that did read is still on its way: the file is already
   * that load's, not the bytes the viewer shows.
   */
  abandon(attempt: number): boolean {
    const wasPending = this.pending.delete(attempt);
    if (!this.replacing.has(attempt)) {
      this.failed.add(attempt);
    }
    // The last load still on its way ends the loading, whichever began last.
    if (!wasPending || this.current === 0 || this.pending.size > 0) {
      return false;
    }
    this.loading = false;
    return true;
  }

  /** `attempt` reads the annotations kept for its bytes, until `storeRead`. */
  readingStore(attempt: number, sha256: string): void {
    this.storeReading.set(attempt, sha256);
  }

  storeRead(attempt: number): void {
    this.storeReading.delete(attempt);
  }

  /**
   * Whether an annotation store save about `load` may be written. Unlike
   * other messages it is still taken while new bytes are read: it is filed
   * under the hash of the bytes it was made on, and dropping it loses the
   * change. Once a load that will send reads the same store, a save would come too
   * late for it. One a newer load has replaced never sends (`pending`), so
   * its read must not hold back the saves of the bytes shown instead.
   */
  acceptsStoreSave(load: number, sha256: string): boolean {
    if (load !== this.current) {
      return false;
    }
    for (const [attempt, readingHash] of this.storeReading) {
      if (readingHash === sha256 && this.pending.has(attempt)) {
        return false;
      }
    }
    return true;
  }

  /** The viewer reported a view of the load it shows (`current`). */
  viewReported(): void {
    this.viewedLoad = this.current;
  }

  /**
   * Whether the viewer has opened the PDF it shows, and so can export it.
   * Kept per load, not per report: a reload that could not read the file
   * leaves the viewer on its PDF, which the next report may be long in coming.
   */
  get isOpen(): boolean {
    return this.viewedLoad === this.current;
  }

  /** Whether a message is about the bytes the viewer shows now. */
  isCurrent(load: number): boolean {
    return !this.loading && load === this.current;
  }
}
