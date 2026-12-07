import assert from "node:assert/strict";
import test from "node:test";
import { ObsidianConfigWriter } from "../../../src/plugins/obsidianCompat/config-writer";
import { fakeHost } from "../../support/vscode-fake";
import { memoryFiles } from "../../support/memory-files";
import { compatFixture } from "./fixture";

const ROOT = "file:///vault";
const FOLDER = `${ROOT}/.obsidian`;
const BOOKMARKS = `${FOLDER}/bookmarks.json`;

interface Bookmarks {
  items: { type: string; path: string }[];
  [key: string]: unknown;
}

function writerFixture(configFolder = ".obsidian") {
  const disk = memoryFiles();
  const warnings: string[] = [];
  const writer = new ObsidianConfigWriter({
    host: fakeHost({ workspace: disk.workspace }),
    configFolder: () => configFolder,
    warn: (message) => {
      warnings.push(message);
    },
  });
  return { disk, writer, warnings };
}

function addBookmark(path: string) {
  return (current: unknown) => {
    const bookmarks = (current ?? { items: [] }) as Bookmarks;
    return {
      ...bookmarks,
      items: [...bookmarks.items, { type: "file", path }],
    };
  };
}

function tempFiles(disk: ReturnType<typeof memoryFiles>): string[] {
  return [...disk.files.keys()].filter((uri) => uri.endsWith(".tmp"));
}

/** Another program writes `uri` at the writer's second look, `times` times. */
function writeBetweenReadAndRename(
  disk: ReturnType<typeof memoryFiles>,
  times: number,
) {
  let looks = 0;
  let writes = 0;
  disk.hooks.beforeVersion = (uri) => {
    if (uri !== BOOKMARKS) {
      return;
    }
    looks += 1;
    if (looks % 2 === 0 && writes < times) {
      writes += 1;
      const current = JSON.parse(disk.text(uri) ?? '{"items":[]}');
      current.items.push({ type: "file", path: `Obsidian ${writes}.md` });
      disk.write(uri, JSON.stringify(current));
    }
  };
}

test("an update keeps unknown fields and writes two-space JSON", async () => {
  const { disk, writer } = writerFixture();
  const original = {
    items: [{ type: "group", title: "Work", items: [], ctime: 1 }],
    "x-future": { kept: true },
  };
  disk.write(BOOKMARKS, JSON.stringify(original));

  const written = await writer.update(
    ROOT,
    "bookmarks.json",
    addBookmark("A.md"),
  );

  const expected = {
    items: [...original.items, { type: "file", path: "A.md" }],
    "x-future": { kept: true },
  };
  assert.deepEqual(written, expected);
  assert.equal(disk.text(BOOKMARKS), JSON.stringify(expected, null, 2));
  assert.deepEqual(tempFiles(disk), []);
});

test("an external write between the read and the rename is retried on the new contents", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');
  writeBetweenReadAndRename(disk, 1);
  const seen: unknown[] = [];

  await writer.update(ROOT, "bookmarks.json", (current) => {
    seen.push(structuredClone(current));
    return addBookmark("A.md")(current);
  });

  assert.deepEqual(seen, [
    { items: [] },
    { items: [{ type: "file", path: "Obsidian 1.md" }] },
  ]);
  assert.deepEqual(JSON.parse(disk.text(BOOKMARKS)!).items, [
    { type: "file", path: "Obsidian 1.md" },
    { type: "file", path: "A.md" },
  ]);
  assert.deepEqual(tempFiles(disk), []);
});

test("a second external write fails the update with a message and keeps the external change", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');
  writeBetweenReadAndRename(disk, 2);

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /bookmarks\.json changed on disk while Lumiere was saving it/,
  );
  assert.deepEqual(JSON.parse(disk.text(BOOKMARKS)!).items, [
    { type: "file", path: "Obsidian 1.md" },
    { type: "file", path: "Obsidian 2.md" },
  ]);
  assert.deepEqual(tempFiles(disk), []);
});

test("an edit that keeps the mtime and size is still seen", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[{"type":"file","path":"Plan A.md"}]}');
  let looks = 0;
  disk.hooks.beforeVersion = (uri) => {
    const file = disk.files.get(uri);
    if (uri === BOOKMARKS && ++looks === 2 && file) {
      disk.files.set(uri, {
        text: file.text.replace("Plan A", "Plan B"),
        mtime: file.mtime,
      });
    }
  };

  await writer.update(ROOT, "bookmarks.json", addBookmark("A.md"));

  assert.deepEqual(
    JSON.parse(disk.text(BOOKMARKS)!).items.map(
      (item: { path: string }) => item.path,
    ),
    ["Plan B.md", "A.md"],
  );
});

test("a failed temporary-file write leaves nothing behind", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');
  const files = disk.workspace.files!;
  files.writeText = async (uri, text) => {
    disk.write(uri, text.slice(0, 3));
    throw new Error("ENOSPC");
  };

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /ENOSPC/,
  );
  assert.equal(disk.text(BOOKMARKS), '{"items":[]}');
  assert.deepEqual(tempFiles(disk), []);
});

test("reading through a symbolic link is refused, and a missing folder reads as missing", async () => {
  const { disk, writer } = writerFixture();
  assert.equal(await writer.read(ROOT, "bookmarks.json"), undefined);
  disk.write(BOOKMARKS, '{"items":[]}');
  disk.links.add(BOOKMARKS);
  await assert.rejects(
    writer.read(ROOT, "bookmarks.json"),
    /escapes the vault/,
  );
});

test("a file created or deleted meanwhile counts as a change", async () => {
  const { disk, writer } = writerFixture();
  disk.folders.add(FOLDER);
  let looks = 0;
  disk.hooks.beforeVersion = (uri) => {
    if (uri === BOOKMARKS && ++looks === 2) {
      disk.write(BOOKMARKS, '{"items":[{"type":"file","path":"B.md"}]}');
    }
  };

  await writer.update(ROOT, "bookmarks.json", addBookmark("A.md"));

  assert.deepEqual(
    JSON.parse(disk.text(BOOKMARKS)!).items.map(
      (item: { path: string }) => item.path,
    ),
    ["B.md", "A.md"],
  );
});

test("a failed rename removes the temporary file and leaves the original", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');
  disk.hooks.beforeReplace = () => {
    throw new Error("EBUSY");
  };

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /EBUSY/,
  );
  assert.equal(disk.text(BOOKMARKS), '{"items":[]}');
  assert.deepEqual(tempFiles(disk), []);
});

test("a config folder or file reached through a symbolic link is refused", async () => {
  for (const link of [FOLDER, BOOKMARKS]) {
    const { disk, writer } = writerFixture();
    disk.write(BOOKMARKS, '{"items":[]}');
    disk.links.add(link);
    let calls = 0;

    await assert.rejects(
      writer.update(ROOT, "bookmarks.json", () => {
        calls += 1;
        return {};
      }),
      /escapes the vault/,
    );
    assert.equal(calls, 0);
    assert.equal(disk.text(BOOKMARKS), '{"items":[]}');
    assert.deepEqual(tempFiles(disk), []);
  }
});

test("a file that is a symbolic link inside the folder is not replaced", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');
  const authorize = disk.workspace.files!.authorize!;
  disk.links.add(BOOKMARKS);
  disk.workspace.files!.authorize = async (root, uri) =>
    uri === BOOKMARKS ? undefined : authorize(root, uri);

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /bookmarks\.json is a symbolic link/,
  );
  assert.equal(disk.text(BOOKMARKS), '{"items":[]}');
});

test("the config folder is created only when the caller asks", async () => {
  const { disk, writer } = writerFixture();

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /This vault has no \.obsidian folder, so bookmarks\.json was not changed/,
  );
  assert.equal(disk.folders.size, 0);
  assert.equal(disk.files.size, 0);

  await writer.update(ROOT, "bookmarks.json", addBookmark("A.md"), {
    create: true,
  });
  assert.deepEqual([...disk.folders], [FOLDER]);
  assert.deepEqual(JSON.parse(disk.text(BOOKMARKS)!), {
    items: [{ type: "file", path: "A.md" }],
  });
});

test("a missing file in an existing folder is created from undefined", async () => {
  const { disk, writer } = writerFixture();
  disk.folders.add(FOLDER);
  let seen: unknown = "unset";

  await writer.update(ROOT, "types.json", (current) => {
    seen = current;
    return { types: { status: "text" } };
  });

  assert.equal(seen, undefined);
  assert.deepEqual(JSON.parse(disk.text(`${FOLDER}/types.json`)!), {
    types: { status: "text" },
  });
});

test("invalid JSON is not overwritten", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, "{ not json");

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /bookmarks\.json is not valid JSON/,
  );
  assert.equal(disk.text(BOOKMARKS), "{ not json");
});

test("updates to one file run one after another, each on the last one's result", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');
  let releaseFirst!: () => void;
  const firstHeld = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let replaces = 0;
  disk.hooks.beforeReplace = async () => {
    if (++replaces === 1) {
      await firstHeld;
    }
  };

  const first = writer.update(ROOT, "bookmarks.json", addBookmark("A.md"));
  const second = writer.update(ROOT, "bookmarks.json", addBookmark("B.md"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(replaces, 1, "the second update waits for the first");
  releaseFirst();
  await Promise.all([first, second]);

  assert.deepEqual(
    JSON.parse(disk.text(BOOKMARKS)!).items.map(
      (item: { path: string }) => item.path,
    ),
    ["A.md", "B.md"],
  );
});

test("a failed update does not stop the next one", async () => {
  const { disk, writer } = writerFixture();
  disk.write(BOOKMARKS, '{"items":[]}');

  const failed = writer.update(ROOT, "bookmarks.json", () => {
    throw new Error("not found");
  });
  const next = writer.update(ROOT, "bookmarks.json", addBookmark("A.md"));

  await assert.rejects(failed, /not found/);
  await next;
  assert.equal(JSON.parse(disk.text(BOOKMARKS)!).items.length, 1);
});

test("the configured config folder is used", async () => {
  const { disk, writer } = writerFixture("config/obsidian");
  const target = `${ROOT}/config/obsidian/bookmarks.json`;
  disk.write(target, '{"items":[]}');

  assert.equal(await writer.read(ROOT, "bookmarks.json"), '{"items":[]}');
  await writer.update(ROOT, "bookmarks.json", addBookmark("A.md"));

  assert.equal(JSON.parse(disk.text(target)!).items.length, 1);
  assert.equal(disk.files.has(BOOKMARKS), false);
});

test("bookmarks.json is read and watched on demand", async () => {
  const { disk, writer } = writerFixture();
  assert.equal(await writer.read(ROOT, "bookmarks.json"), undefined);
  let changes = 0;
  const stop = writer.watch(ROOT, "bookmarks.json", () => {
    changes += 1;
  });

  disk.write(BOOKMARKS, '{"items":[]}');
  await stop();
  disk.write(BOOKMARKS, '{"items":[{}]}');

  assert.equal(changes, 1);
  assert.equal(await writer.read(ROOT, "bookmarks.json"), '{"items":[{}]}');
});

test("a host that cannot replace files refuses the update before writing", async () => {
  const disk = memoryFiles();
  delete disk.workspace.files!.replace;
  const writer = new ObsidianConfigWriter({
    host: fakeHost({ workspace: disk.workspace }),
    configFolder: () => ".obsidian",
    warn() {},
  });
  disk.write(BOOKMARKS, '{"items":[]}');

  await assert.rejects(
    writer.update(ROOT, "bookmarks.json", addBookmark("A.md")),
    /cannot replace files safely/,
  );
  assert.equal(disk.text(BOOKMARKS), '{"items":[]}');
});

test("the plugin publishes the service without reading or watching bookmarks.json", async () => {
  const f = await compatFixture();
  assert.ok(f.root.service("obsidianConfigFiles"));
  assert.equal(
    f.reads.some((uri) => uri.endsWith("/bookmarks.json")),
    false,
  );
  assert.equal(
    [...f.watchers.keys()].some((uri) => uri.endsWith("/bookmarks.json")),
    false,
  );
  await f.fiber.dispose();
});
