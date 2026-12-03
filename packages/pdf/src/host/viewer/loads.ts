/**
 * Which load of the PDF the viewer has. Each `load` message carries a number
 * (1, 2, 3…); a message about another number, or one that arrives while new
 * bytes are on their way, is about bytes the viewer no longer shows.
 */
export class ViewerLoads {
  /** The number of the last `load` sent; 0 before the first. */
  current = 0;
  /** New bytes are being read for the viewer. */
  loading = false;
  /** Counts loads begun: only the newest may end the loading state. */
  private attempts = 0;
  /** Loads begun and not yet sent or abandoned. */
  private inFlight = 0;
  /** Attempts whose read gave no bytes: they do not supersede an older load that read. */
  private readonly failed = new Set<number>();
  /** Loads reading the annotation store for the bytes they will send. */
  private storeReads = 0;

  /** A load starts reading the file; returns its attempt for `abandon`. */
  begin(): number {
    this.loading = true;
    this.inFlight++;
    return ++this.attempts;
  }

  /** The number the bytes about to be sent go under. */
  next(): number {
    return ++this.current;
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
   * still go on to `next()`.
   */
  claim(attempt: number): boolean {
    if (!this.isLatest(attempt)) {
      this.finished();
      return false;
    }
    // Every attempt up to this one is now decided: a later one blocks the rest.
    this.failed.clear();
    return true;
  }

  /** The viewer has been sent the new bytes; newer ones may still be on their way. */
  finished(): void {
    this.inFlight--;
    this.loading = this.inFlight > 0;
  }

  /**
   * The read of `attempt` gave no bytes. A newer load ends the loading
   * itself; a failed read sent nothing, so the viewer still has the current
   * load's bytes and goes on with them. Returns whether it does. Not while
   * an older load that did read is still on its way: the file is already
   * that load's, not the bytes the viewer shows.
   */
  abandon(attempt: number): boolean {
    this.inFlight--;
    this.failed.add(attempt);
    if (attempt !== this.attempts || this.current === 0 || this.inFlight > 0) {
      return false;
    }
    this.loading = false;
    return true;
  }

  /** A load reads the annotations kept for its bytes, until `storeRead`. */
  readingStore(): void {
    this.storeReads++;
  }

  storeRead(): void {
    this.storeReads--;
  }

  /**
   * Whether an annotation store save about `load` may be written. Unlike
   * other messages it is still taken while new bytes are read: it is filed
   * under the hash of the bytes it was made on, and dropping it loses the
   * change. Once a load reads the store, a save would come too late for it.
   */
  acceptsStoreSave(load: number): boolean {
    return load === this.current && this.storeReads === 0;
  }

  /** Whether a message is about the bytes the viewer shows now. */
  isCurrent(load: number): boolean {
    return !this.loading && load === this.current;
  }
}
