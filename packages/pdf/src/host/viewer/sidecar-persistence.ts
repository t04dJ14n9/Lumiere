import type { PdfAnnotationFiles } from "../../shared/host";

/*
 * What every store of a PDF's sidecar files (annotations, bookmarks) does the
 * same way, so it lives once: saves to one file run in order, and a save
 * publishes only if the file still holds what the save read. Each store keeps
 * its own merge rules and its own watch state.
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
