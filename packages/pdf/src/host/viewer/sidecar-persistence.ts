import type { PdfAnnotationFiles } from "../../shared/host";

/*
 * What every store of a PDF's sidecar files (annotations, bookmarks) does the
 * same way, so it lives once: saves to one file run in order, a save
 * publishes only if the file still holds what the save read, and the file
 * being watched moves with its key. Each store keeps its own merge rules.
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

/**
 * The one file a store or a view watches, by the key of the bytes it follows:
 * what goes with it (`value`) and the watcher's stop are held together, and
 * moving to another file stops the watcher of the one before. When to move is
 * the owner's: it compares keys itself.
 */
export class WatchedFile<T = undefined> {
  private held: { key: string; value: T; stop: () => void } | undefined;

  get key(): string | undefined {
    return this.held?.key;
  }

  get value(): T | undefined {
    return this.held?.value;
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
  hold(key: string, value: T, stop: () => void): void {
    this.release();
    this.held = { key, value, stop };
  }
}

/**
 * Publish `change.written` as the file for `sha256` only if it still holds
 * `change.disk`. False when another window saved first, and the save reads and
 * merges again. A host without conditional replacement compares and writes,
 * which is as good within one host, whose saves queue.
 */
export async function replaceIfUnchanged(
  files: PdfAnnotationFiles,
  uri: string,
  sha256: string,
  change: { disk: string | undefined; written: string | undefined },
): Promise<boolean> {
  if (files.replace) {
    return files.replace(uri, sha256, change);
  }
  if ((await files.read(uri, sha256)) !== change.disk) {
    return false;
  }
  await files.write(uri, sha256, change.written);
  return true;
}
