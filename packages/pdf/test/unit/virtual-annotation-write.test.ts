import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import "./support/install-fake-vscode";
import {
  Uri,
  FileSystemError,
  workspace,
  FileType,
} from "./support/fake-vscode";
import { vscodePdfFiles } from "../../src/extension/pdf-files";

const hash = "a".repeat(64);

async function providerWorkspace(
  t: TestContext,
  beforeRename?: (from: string, to: string) => Promise<void>,
) {
  const root = await fs.mkdtemp(join(tmpdir(), "annotation-provider-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const folder = Uri.parse("virtual://" + root);
  t.mock.method(workspace, "getWorkspaceFolder", () => ({ uri: folder }));
  const moved = new Set<string>();
  const deleted: string[] = [];
  async function provider<T>(operation: Promise<T>) {
    try {
      return await operation;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw FileSystemError.FileNotFound();
      }
      throw error;
    }
  }
  const original = workspace.fs;
  t.after(() => {
    workspace.fs = original;
  });
  workspace.fs = Object.assign({}, original, {
    stat: (uri: Uri) =>
      provider(
        fs.stat(uri.path).then((s) => ({
          type: s.isDirectory() ? FileType.Directory : FileType.File,
          mtime: s.mtimeMs,
          size: s.size,
        })),
      ),
    createDirectory: (uri: Uri) => fs.mkdir(uri.path, { recursive: true }),
    readDirectory: (uri: Uri) =>
      provider(fs.readdir(uri.path).then((names) => names.map((n) => [n, 0]))),
    readFile: (uri: Uri) => provider(fs.readFile(uri.path)),
    writeFile: (uri: Uri, bytes: Uint8Array) =>
      provider(fs.writeFile(uri.path, bytes)),
    rename: async (from: Uri, to: Uri, options: { overwrite: boolean }) => {
      await beforeRename?.(from.path, to.path);
      if (
        !options.overwrite &&
        (await fs.stat(to.path).then(
          () => true,
          () => false,
        ))
      ) {
        throw new FileSystemError("exists", "FileExists");
      }
      await provider(fs.rename(from.path, to.path));
      moved.add(from.path);
    },
    delete: async (uri: Uri, options?: { recursive?: boolean }) => {
      deleted.push(uri.path);
      const stat = await provider(fs.stat(uri.path));
      if (stat.isDirectory() && !options?.recursive) {
        await fs.rmdir(uri.path);
      } else {
        await fs.rm(uri.path, { recursive: options?.recursive ?? false });
      }
    },
  });
  const parent = join(root, ".vscodian/pdf-annotations");
  const file = join(parent, hash + ".json");
  await fs.mkdir(parent, { recursive: true });
  const replace = (disk: string | undefined, written: string | undefined) =>
    vscodePdfFiles.annotations.replace!(folder.toString(), hash, {
      disk,
      written,
    });
  return { file, parent, moved, deleted, replace };
}

test("a persistent provider recovers an abandoned lock", async (t) => {
  const { file, replace } = await providerWorkspace(t);
  // Taken at time 0, so its lease is long over.
  const owner = "0-1-00-00000000-0000-0000-0000-000000000000";
  await fs.mkdir(join(file + ".lock", owner), { recursive: true });
  assert.equal(await replace(undefined, "new"), false);
  assert.equal(await replace(undefined, "new"), true);
  assert.equal(await fs.readFile(file, "utf8"), "new");
});

test("a successful provider rename needs no delete of the moved temp path", async (t) => {
  const { parent, replace, moved, deleted } = await providerWorkspace(t);
  assert.equal(await replace(undefined, "new"), true);
  assert.deepEqual(
    deleted.filter((path) => moved.has(path)),
    [],
  );
  assert.deepEqual(await fs.readdir(parent), [hash + ".json"]);
});

for (const written of ["paused write", undefined]) {
  test(`a provider writer resuming an expired ${written ? "replacement" : "deletion"} cannot overwrite the winner`, async (t) => {
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    let announce!: () => void;
    const entered = new Promise<void>((resolve) => {
      announce = resolve;
    });
    let first = true;
    // On Windows the provider's path has slashes where the file's has backslashes.
    const isFile = (path: string) =>
      path
        .replaceAll("\\", "/")
        .endsWith(`/.vscodian/pdf-annotations/${hash}.json`);
    const { file, replace } = await providerWorkspace(t, async (from, to) => {
      if (first && (isFile(from) || isFile(to))) {
        first = false;
        announce();
        await paused;
      }
    });
    await fs.writeFile(file, "original");
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const pending = replace("original", written);
    await entered;
    now += 120_000;
    try {
      assert.equal(await replace("original", "winner"), false);
      assert.equal(await replace("original", "winner"), true);
    } finally {
      resume();
    }
    assert.equal(await pending, false);
    assert.equal(await fs.readFile(file, "utf8"), "winner");
  });
}
