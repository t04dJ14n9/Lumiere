/*
 * What the annotation store does to its sidecar file: saves to one file run in
 * order, those that wait share one write, a save publishes only if the file
 * still holds what the save read, and the file being watched moves with its key.
 */

/**
 * Run `run` after the saves already queued under `key`, so two saves to one
 * file never read, merge and write it at once. A failed save does not stop the
 * queue; `run`'s own result is what the caller gets.
 */
export function queueOn<T>(
  queues: Map<string, Promise<void>>,
  key: string,
  run: () => Promise<T>,
): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(run);
  const settled = next.then(
    () => undefined,
    () => undefined,
  );
  queues.set(key, settled);
  void settled.then(() => {
    if (queues.get(key) === settled) {
      queues.delete(key);
    }
  });
  return next;
}

/** What a queued write will take when its turn comes. */
export interface WaitingWrite<T> {
  readonly batch: T[];
  readonly done: Promise<void>;
}

/**
 * Queue `item` for `key` like `queueOn`, except that it joins the write
 * already waiting there: a slow disk sees one write for all that came while
 * the one before ran.
 */
export function joinWrite<T>(
  files: {
    queues: Map<string, Promise<void>>;
    waiting: Map<string, WaitingWrite<T>>;
  },
  key: string,
  item: T,
  write: (batch: T[]) => Promise<void>,
): Promise<void> {
  const next = files.waiting.get(key);
  if (next) {
    next.batch.push(item);
    return next.done;
  }
  const batch = [item];
  const done = queueOn(files.queues, key, () => {
    files.waiting.delete(key);
    return write(batch);
  });
  files.waiting.set(key, { batch, done });
  return done;
}

/** Moving to another annotation file stops the previous watcher. */
export class WatchedFile {
  private held: { key: string; stop: () => void } | undefined;

  get key(): string | undefined {
    return this.held?.key;
  }

  /** Stop watching the file held, if any. The key it had, for the owner's own cleanup. */
  release(): string | undefined {
    const held = this.held;
    this.held = undefined;
    held?.stop();
    return held?.key;
  }

  /**
   * Hold `key`'s file, whose watcher `stop` ends. The owner lets the file
   * before go (`release`) before it starts the watcher; one still held here
   * is let go too, so no watcher is left running.
   */
  hold(key: string, stop: () => void): void {
    this.release();
    this.held = { key, stop };
  }
}
