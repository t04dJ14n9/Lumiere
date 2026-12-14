/**
 * The reads of Markdown notes for the PDF backlink index, at most `limit` at a
 * time across the folder scan and the file watcher. A burst of events waits
 * its turn instead of starting one read each.
 *
 * A note already waiting for its turn is read once. A note being read is not
 * shared: a change that lands during a read is read again afterwards, so the
 * index never keeps the bytes of an older save.
 */
export class NoteReads {
  private active = 0;
  /** Reads not yet started; `head` is the next one, so a burst is O(1) per start. */
  private readonly waiting: (() => Promise<void>)[] = [];
  private head = 0;
  private readonly queued = new Map<string, Promise<boolean>>();
  private isStopped = false;

  constructor(private readonly limit: number) {}

  /**
   * Reads one note with `job`, which resolves to whether the index changed.
   * A read that fails counts as unchanged.
   */
  read(key: string, job: () => Promise<boolean>): Promise<boolean> {
    const waiting = this.queued.get(key);
    if (waiting) {
      return waiting;
    }
    const done = new Promise<boolean>((resolve) => {
      this.waiting.push(async () => {
        this.queued.delete(key);
        if (this.isStopped) {
          resolve(false);
          return;
        }
        this.active += 1;
        try {
          resolve(await job());
        } catch {
          resolve(false);
        } finally {
          this.active -= 1;
          this.pump();
        }
      });
    });
    this.queued.set(key, done);
    this.pump();
    return done;
  }

  /** Reads that have not started resolve as unchanged; reads in flight finish. */
  stop(): void {
    this.isStopped = true;
    const pending = this.waiting.slice(this.head);
    this.waiting.length = 0;
    this.head = 0;
    for (const start of pending) {
      void start();
    }
  }

  private pump(): void {
    while (this.active < this.limit && this.head < this.waiting.length) {
      const start = this.waiting[this.head]!;
      this.head += 1;
      void start();
    }
    if (this.head === this.waiting.length) {
      this.waiting.length = 0;
      this.head = 0;
    }
  }
}

/**
 * The newest revision of each note. A save, a change, a read that starts and
 * a delete each take a new one from one counter. A read whose revision is no
 * longer the note's newest is stale: the note was saved, changed or deleted
 * after the read began, and the bytes it holds may be older than what is
 * indexed. Revisions never repeat, so a deleted note that is created again is
 * not matched by an older read either.
 */
export class NoteRevisions {
  private clock = 0;
  private readonly newest = new Map<string, number>();

  next(key: string): number {
    const revision = ++this.clock;
    this.newest.set(key, revision);
    return revision;
  }

  isCurrent(key: string, revision: number): boolean {
    return this.newest.get(key) === revision;
  }

  /** The note was deleted or changed owner: every read still in flight is stale. */
  retire(key: string): void {
    this.newest.delete(key);
  }
}
