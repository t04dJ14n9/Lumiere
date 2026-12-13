import { randomBytes } from "node:crypto";
import { lstat, open, realpath, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";

/**
 * Same-directory temp → fsync → rename over the file. `sha256` is the hash of
 * `bytes`, which the caller has computed already (the save hashes the new
 * bytes once, before the disk check), so they are not hashed here. A symbolic
 * link is followed, so the link stays and its target is replaced; a dangling
 * link is refused rather than replaced by a file. An existing file keeps its
 * permission bits: the temp file is created private and takes them before the
 * rename, so a private document never becomes readable by others. Owner and
 * extended attributes are not carried over.
 */
export async function writeAtomicFile(
  targetPath: string,
  bytes: Uint8Array,
  sha256: string,
): Promise<{ sha256: string }> {
  const target = await resolvedTarget(targetPath);
  const mode = await existingMode(target);
  const dir = path.dirname(target);
  const base = path.basename(target);
  const temp = path.join(dir, `.${base}.${randomBytes(8).toString("hex")}.tmp`);
  try {
    // A new file takes the default mode the umask allows.
    const handle = await open(temp, "wx", mode === undefined ? 0o666 : 0o600);
    try {
      await handle.writeFile(bytes);
      if (mode !== undefined) {
        await handle.chmod(mode);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  return { sha256 };
}

/** The file a write replaces: a symbolic link's target, or the path itself when nothing is there. */
async function resolvedTarget(targetPath: string): Promise<string> {
  return realpath(targetPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return refuseDanglingLink(targetPath);
    }
    throw error;
  });
}

/** A link to a missing file is refused: replacing it would turn the link into a file. */
async function refuseDanglingLink(targetPath: string): Promise<string> {
  const link = await lstat(targetPath).catch(() => undefined);
  if (link?.isSymbolicLink()) {
    throw new Error(`${targetPath} is a symbolic link to a missing file`);
  }
  return targetPath;
}

/** The permission bits of an existing file, or `undefined` when there is none. */
async function existingMode(target: string): Promise<number | undefined> {
  return stat(target).then(
    (info) => info.mode & 0o7777,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return undefined;
      }
      throw error;
    },
  );
}
