import { randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";

/** The exclusive lock closes the compare/rename gap between cooperating extension hosts. */
export async function replaceLocalAnnotations(
  file: string,
  change: { disk: string | undefined; written: string | undefined },
): Promise<boolean> {
  await mkdir(dirname(file), { recursive: true });
  const lock = file + ".lock";
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    if (change.written !== undefined) {
      await writeFile(temp, change.written, { flag: "wx" });
    }
    const handle = await open(lock, "wx").catch(
      async (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") {
          throw error;
        }
        await setTimeout(20);
        return undefined;
      },
    );
    if (!handle) {
      return false;
    }
    try {
      const found = await readFile(file, "utf8").catch(missing);
      if (found !== change.disk) {
        return false;
      }
      if (change.written === undefined) {
        await unlink(file).catch(missing);
      } else {
        await rename(temp, file);
      }
      return true;
    } finally {
      await handle.close();
      await unlink(lock);
    }
  } finally {
    await unlink(temp).catch(missing);
  }
}

function missing(error: NodeJS.ErrnoException): undefined {
  if (error.code !== "ENOENT") {
    throw error;
  }
  return undefined;
}
