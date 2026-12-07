import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";

interface Change {
  disk: string | undefined;
  written: string | undefined;
}

/** Paths are relative to the sidecar's parent on the same filesystem. */
interface AnnotationDirectory {
  mkdir(path: string): PromiseLike<unknown>;
  read(path: string): PromiseLike<Uint8Array>;
  write(path: string, bytes: Uint8Array): PromiseLike<void>;
  move(from: string, to: string, overwrite: boolean): PromiseLike<void>;
  remove(path: string, recursive: boolean): PromiseLike<void>;
  names(path: string): PromiseLike<string[]>;
  stat(path: string): PromiseLike<{ directory: boolean; mtime: number }>;
  missing(error: unknown): boolean;
}

const leaseMs = 60_000;
const encodedHost = Buffer.from(hostname()).toString("hex");
const ownerPattern = /^\d+-\d+-[a-f0-9]+-[0-9a-f-]{36}$/u;

function ownerName(): string {
  return [Date.now(), process.pid, encodedHost, randomUUID()].join("-");
}

function expired(timestamp: number): boolean {
  return Math.abs(Date.now() - timestamp) >= leaseMs;
}

function staleOwner(owner: string): boolean {
  const [created, pid, host] = owner.split("-");
  if (expired(Number(created))) {
    return true;
  }
  if (host !== encodedHost || !(Number(pid) > 0)) {
    return false;
  }
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

async function ifPresent<T>(
  dir: AnnotationDirectory,
  action: () => PromiseLike<T>,
): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    if (!dir.missing(error)) {
      throw error;
    }
    return undefined;
  }
}

/** Another writer may already have published a populated lock at this path. */
async function removeEmptyLock(
  dir: AnnotationDirectory,
  lock: string,
): Promise<void> {
  try {
    await ifPresent(dir, () => dir.remove(lock, false));
  } catch (error) {
    const names = await ifPresent(dir, () => dir.names(lock));
    if (names?.length === 0) {
      throw error;
    }
  }
}

async function recoverLock(
  dir: AnnotationDirectory,
  lock: string,
): Promise<void> {
  const stat = await ifPresent(dir, () => dir.stat(lock));
  if (!stat) {
    return;
  }
  if (!stat.directory) {
    // Hosts predating leases used an empty lock file.
    if (expired(stat.mtime)) {
      await removeEmptyLock(dir, lock);
    }
    return;
  }
  const owners = await ifPresent(dir, () => dir.names(lock));
  for (const owner of owners ?? []) {
    if (!ownerPattern.test(owner) || !staleOwner(owner)) {
      return;
    }
    await ifPresent(dir, () => dir.remove(lock + "/" + owner, true));
  }
  await removeEmptyLock(dir, lock);
}

/** The published directory is nonempty, so POSIX rename cannot displace a writer.
 * Both commit operations name the unique owner's directory. After takeover a
 * resumed writer cannot replace the file, delete it, or release its successor.
 */
export async function replaceAnnotations(
  dir: AnnotationDirectory,
  name: string,
  change: Change,
): Promise<boolean> {
  const owner = ownerName();
  const lock = name + ".lock";
  const claim = name + "." + randomUUID() + ".claim";
  await dir.mkdir(claim + "/" + owner);
  let acquired = false;
  try {
    if (change.written !== undefined) {
      await dir.write(
        claim + "/" + owner + "/next",
        new TextEncoder().encode(change.written),
      );
    }
    try {
      await dir.move(claim, lock, false);
      acquired = true;
    } catch (error) {
      if (
        !(await ifPresent(dir, () => dir.stat(lock))) &&
        !isContention(error)
      ) {
        throw error;
      }
      await recoverLock(dir, lock);
      await setTimeout(20);
      return false;
    }
    return await commitChange(dir, name, lock + "/" + owner, change);
  } finally {
    if (acquired) {
      await ifPresent(dir, () => dir.remove(lock + "/" + owner, true));
      await removeEmptyLock(dir, lock);
    } else {
      await dir.remove(claim, true);
    }
  }
}

async function commitChange(
  dir: AnnotationDirectory,
  name: string,
  held: string,
  change: Change,
): Promise<boolean> {
  const bytes = await ifPresent(dir, () => dir.read(name));
  if ((bytes && new TextDecoder().decode(bytes)) !== change.disk) {
    return false;
  }
  try {
    if (change.written !== undefined) {
      await dir.move(held + "/next", name, true);
    } else if (bytes) {
      await dir.move(name, held + "/removed", false);
    }
    return true;
  } catch (error) {
    // A recovered lease no longer has this owner's staging directory.
    if (dir.missing(error)) {
      return false;
    }
    throw error;
  }
}

function isContention(error: unknown): boolean {
  return ["FileExists", "EEXIST", "ENOTEMPTY", "ENOTDIR"].includes(
    (error as NodeJS.ErrnoException).code ?? "",
  );
}

export function replaceLocalAnnotations(
  file: string,
  change: Change,
): Promise<boolean> {
  const path = (relative: string) => join(dirname(file), relative);
  return replaceAnnotations(
    {
      mkdir: (p) => fs.mkdir(path(p), { recursive: true }),
      read: (p) => fs.readFile(path(p)),
      write: (p, bytes) => fs.writeFile(path(p), bytes),
      move: (from, to) => fs.rename(path(from), path(to)),
      remove: (p, recursive) =>
        recursive ? fs.rm(path(p), { recursive }) : removeLocalLock(path(p)),
      names: (p) => fs.readdir(path(p)),
      stat: async (p) => {
        const stat = await fs.lstat(path(p));
        return { directory: stat.isDirectory(), mtime: stat.mtimeMs };
      },
      missing: (error) => (error as NodeJS.ErrnoException).code === "ENOENT",
    },
    basename(file),
    change,
  );
}

async function removeLocalLock(path: string): Promise<void> {
  // rmdir only accepts directories, while unlink handles the old lock file.
  if ((await fs.lstat(path)).isDirectory()) {
    await fs.rmdir(path);
  } else {
    await fs.unlink(path);
  }
}
