import { fakeConfiguration } from "../../support/vscode-fake";
import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as HostVaultSystem from "../../../src/host/vault-system";
import { forgetModules } from "../../support/module-cache";

function loadVaultSystem(vscode: unknown) {
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../../src/host/vault-system.ts") as typeof HostVaultSystem;
  } finally {
    loader._load = originalLoad;
  }
}

test("vault-system traverses directories concurrently in batches and skips ignored paths", async () => {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
  const rootUri = "file:///remote-ceph-workspace";
  const childFolders = Array.from({ length: 40 }, (_, index) => `dir-${index}`);
  const entered: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };

  const { createVaultSystem, STAT_CONCURRENCY } = loadVaultSystem({
    FileType,
    RelativePattern: class {},
    Uri: {
      parse: parseUri,
      joinPath: (base: { toString(): string }, ...parts: string[]) =>
        parseUri(
          `${base.toString().replace(/\/+$/, "")}/${parts.map(encodeURIComponent).join("/")}`,
        ),
    },
    workspace: {
      workspaceFolders: [],
      getWorkspaceFolder: () => undefined,
      onDidChangeTextDocument: () => ({ dispose() {} }),
      onDidCloseTextDocument: () => ({ dispose() {} }),
      onDidRenameFiles: () => ({ dispose() {} }),
      createFileSystemWatcher: () => ({
        onDidCreate: () => ({ dispose() {} }),
        onDidChange: () => ({ dispose() {} }),
        onDidDelete: () => ({ dispose() {} }),
        dispose() {},
      }),
      fs: {
        async readDirectory(uri: { path: string }) {
          entered.push(uri.path);
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 10));
          inFlight--;
          if (uri.path === "/remote-ceph-workspace") {
            return [
              [".obsidian", FileType.Directory],
              [".git", FileType.Directory],
              ["node_modules", FileType.Directory],
              ...childFolders.map(
                (name) => [name, FileType.Directory] as const,
              ),
            ];
          }
          return [["guide.md", FileType.File]];
        },
        async stat() {
          return { type: FileType.File, mtime: 100, size: 42 };
        },
      },
    },
    window: { showWarningMessage() {} },
  });

  const system = createVaultSystem(
    {
      extensionUri: parseUri("file:///ext") as never,
      storageUri: undefined,
    } as never,
    fakeConfiguration(),
  );

  const listing = await system.list(rootUri, 50_000);
  assert.equal(maxInFlight, STAT_CONCURRENCY);
  assert.equal(listing.files.length, childFolders.length);
  assert.equal(listing.partial, false);
  assert.ok(!entered.some((path) => path.includes("node_modules")));
  assert.ok(!entered.some((path) => path.includes(".git")));
  assert.ok(!entered.some((path) => path.includes(".obsidian")));
});

test("vault-system skips what files.exclude hides and limits notes apart from other files", async () => {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const folder = { uri: parseUri("file:///repo") };
  const entered: string[] = [];
  const tree: Record<string, [string, number][]> = {
    "/repo": [
      ["app.ts", FileType.File],
      ["debug.log", FileType.File],
      ...Array.from(
        { length: 30 },
        (_, n) => [`image-${n}.png`, FileType.File] as [string, number],
      ),
      ["out", FileType.Directory],
      ["notes", FileType.Directory],
    ],
    "/repo/out": [["Generated.md", FileType.File]],
    "/repo/notes": Array.from(
      { length: 5 },
      (_, n) => [`Note ${n}.md`, FileType.File] as [string, number],
    ),
  };
  const { createVaultSystem } = loadVaultSystem({
    FileType,
    RelativePattern: class {},
    Uri: {
      parse: parseUri,
      joinPath: (base: { toString(): string }, ...parts: string[]) =>
        parseUri(
          `${base.toString().replace(/\/+$/, "")}/${parts.map(encodeURIComponent).join("/")}`,
        ),
    },
    workspace: {
      workspaceFolders: [folder],
      getWorkspaceFolder: () => folder,
      getConfiguration: (section: string) => ({
        get: (key: string) =>
          section === "files" && key === "exclude"
            ? { out: true, "**/*.log": true, "**/*.ts": false }
            : undefined,
      }),
      fs: {
        async readDirectory(uri: { path: string }) {
          entered.push(uri.path);
          return tree[uri.path] ?? [];
        },
        async stat() {
          return { type: FileType.File, mtime: 1, size: 1 };
        },
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );

  const listing = await system.list("file:///repo", 10);
  const paths = listing.files.map((file) => file.path);
  assert.ok(!entered.includes("/repo/out"), "an excluded folder is not walked");
  assert.ok(!paths.includes("debug.log"));
  assert.ok(paths.includes("app.ts"), "a pattern set to false is off");
  assert.equal(
    paths.filter((path) => path.endsWith(".md")).length,
    5,
    "every note, though other files filled the limit first",
  );
  assert.equal(paths.filter((path) => !path.endsWith(".md")).length, 10);
  assert.equal(listing.partial, true);
});

test("vault-system stats the notes before the listing and the other files after it", async () => {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const statted: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { createVaultSystem } = loadVaultSystem({
    FileType,
    RelativePattern: class {},
    Uri: {
      parse: parseUri,
      joinPath: (base: { toString(): string }, ...parts: string[]) =>
        parseUri(
          `${base.toString().replace(/\/+$/, "")}/${parts.map(encodeURIComponent).join("/")}`,
        ),
    },
    workspace: {
      workspaceFolders: [],
      getWorkspaceFolder: () => undefined,
      fs: {
        async readDirectory() {
          return [
            ["Note.md", FileType.File],
            ["Other.markdown", FileType.File],
            ...Array.from(
              { length: 200 },
              (_, n) => [`src-${n}.ts`, FileType.File] as [string, number],
            ),
            ["image.png", FileType.File],
          ];
        },
        async stat(uri: { path: string }) {
          // A slow file system: other files' stats wait for the test.
          if (!/\.(md|markdown)$/.test(uri.path)) {
            await gate;
          }
          statted.push(uri.path);
          const size = uri.path.length;
          return { type: FileType.File, mtime: 7, ctime: 5, size };
        },
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );

  const listing = await system.list("file:///repo", 50_000);
  // Only the notes were statted before the listing came back.
  assert.deepEqual(statted.sort(), ["/repo/Note.md", "/repo/Other.markdown"]);
  assert.equal(listing.files.length, 203);
  const image = listing.files.find((file) => file.path === "image.png")!;
  assert.equal(image.statPending, true);
  const note = listing.files.find((file) => file.path === "Note.md")!;
  assert.deepEqual(
    [note.mtime, note.ctime, note.size, note.statPending],
    [7, 5, 13, undefined],
  );
  // The other files' stats follow.
  release();
  const stats = await listing.stats!;
  assert.equal(stats.length, 201);
  assert.deepEqual(
    stats.find((file) => file.path === "image.png"),
    {
      uri: "file:///repo/image.png",
      path: "image.png",
      mtime: 7,
      ctime: 5,
      size: 15,
    },
  );
  assert.equal(statted.length, 203);
});

test("vault-system reports the unsaved text of .markdown and .MD notes, not of other documents", () => {
  let changed = (_event: unknown) => {};
  let closed = (_document: unknown) => {};
  const { createVaultSystem } = loadVaultSystem({
    workspace: {
      onDidChangeTextDocument: (listener: typeof changed) => {
        changed = listener;
        return { dispose() {} };
      },
      onDidCloseTextDocument: (listener: typeof closed) => {
        closed = listener;
        return { dispose() {} };
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  const edited: string[] = [];
  const left: string[] = [];
  system.onDocumentChanged((uri) => edited.push(uri));
  system.onDocumentClosed((uri) => left.push(uri));
  const document = (path: string) => ({
    uri: { path, toString: () => `file://${path}` },
    getText: () => "text",
  });
  for (const path of ["/v/A.md", "/v/B.markdown", "/v/C.MD", "/v/D.txt"]) {
    changed({ document: document(path), contentChanges: [{}] });
    closed(document(path));
  }
  const notes = ["file:///v/A.md", "file:///v/B.markdown", "file:///v/C.MD"];
  assert.deepEqual(edited, notes);
  assert.deepEqual(left, notes);
});

test("vault-system reads an edited note's text only when the listener asks for it", () => {
  let changed = (_event: unknown) => {};
  const { createVaultSystem } = loadVaultSystem({
    workspace: {
      onDidChangeTextDocument: (listener: typeof changed) => {
        changed = listener;
        return { dispose() {} };
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  let reads = 0;
  let text = "one";
  let read: (() => string) | undefined;
  system.onDocumentChanged((_uri, current) => {
    read = current;
  });
  changed({
    document: {
      uri: { path: "/v/A.md", toString: () => "file:///v/A.md" },
      getText: () => {
        reads++;
        return text;
      },
    },
    contentChanges: [{}],
  });
  // Typing sends this per keystroke; the index waits for a pause first.
  assert.equal(reads, 0);
  text = "two";
  assert.equal(read?.(), "two");
  assert.equal(reads, 1);
});

test("vault-system lets Excluded files use globs only when the filters are an explicit VS Code setting", () => {
  const { createVaultSystem } = loadVaultSystem({});
  const settingsOf = (inspected: Record<string, unknown> | undefined) =>
    createVaultSystem({ storageUri: undefined } as never, {
      ...fakeConfiguration(),
      get: (key, fallback) =>
        key === "vault.excludedFiles" ? (["*.pdf"] as never) : fallback,
      inspect: () => inspected,
    }).settings("file:///ws");
  // Nothing set in VS Code: the filters came from `.obsidian/app.json`.
  assert.equal(settingsOf(undefined).excludedFilesAllowGlobs, false);
  assert.equal(
    settingsOf({ key: "x", defaultValue: [] }).excludedFilesAllowGlobs,
    false,
  );
  assert.equal(
    settingsOf({ globalValue: ["*.pdf"] }).excludedFilesAllowGlobs,
    true,
  );
  assert.equal(
    settingsOf({ workspaceFolderValue: ["*.pdf"] }).excludedFilesAllowGlobs,
    true,
  );
});

test("vault-system says file names ignore case where VS Code's workspace folders do", (t) => {
  const { createVaultSystem } = loadVaultSystem({});
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", platform));
  for (const [name, files] of [
    ["win32", true],
    ["darwin", true],
    ["linux", false],
  ] as const) {
    Object.defineProperty(process, "platform", { value: name });
    assert.equal(system.ignoresCase?.("file:///C:/Notes"), files, name);
    assert.equal(
      system.ignoresCase?.("vscode-remote://ssh/Notes"),
      false,
      `${name}: another file system decides for itself`,
    );
  }
});

test("vault-system's watch applies a files.exclude change to the events after it", async () => {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const folder = { uri: parseUri("file:///repo") };
  let exclude: Record<string, boolean> = { "**/*.log": true };
  const created: ((uri: unknown) => void)[] = [];
  const { createVaultSystem } = loadVaultSystem({
    FileType,
    RelativePattern: class {},
    Uri: {
      parse: parseUri,
      joinPath: (base: { toString(): string }, ...parts: string[]) =>
        parseUri(
          `${base.toString().replace(/\/+$/, "")}/${parts.map(encodeURIComponent).join("/")}`,
        ),
    },
    workspace: {
      workspaceFolders: [folder],
      getWorkspaceFolder: () => folder,
      getConfiguration: (section: string) => ({
        get: (key: string) =>
          section === "files" && key === "exclude" ? exclude : undefined,
      }),
      createFileSystemWatcher: () => ({
        onDidCreate: (listener: (uri: unknown) => void) => {
          created.push(listener);
          return { dispose() {} };
        },
        onDidChange: () => ({ dispose() {} }),
        onDidDelete: () => ({ dispose() {} }),
        dispose() {},
      }),
      onDidRenameFiles: () => ({ dispose() {} }),
      fs: {
        async stat() {
          return { type: FileType.File, mtime: 1, size: 1 };
        },
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  const seen: string[] = [];
  system.watch("file:///repo", (event) => {
    if (event.type !== "delete") {
      seen.push(event.file.path);
    }
  });

  created[0]!(parseUri("file:///repo/build/first.md"));
  await new Promise((resolve) => setImmediate(resolve));
  exclude = { build: true };
  created[0]!(parseUri("file:///repo/build/second.md"));
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(seen, ["build/first.md"]);
});

/**
 * A watched vault at file:///repo over a fake VS Code whose folders are the
 * keys of `tree`. `created` and `renamed` report a file event as VS Code does.
 */
function watchedFolders(tree: Record<string, [string, number][]>) {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const created: ((uri: unknown) => void)[] = [];
  const renamed: ((event: unknown) => void)[] = [];
  const { createVaultSystem } = loadVaultSystem({
    FileType,
    RelativePattern: class {},
    Uri: {
      parse: parseUri,
      joinPath: (base: { toString(): string }, ...parts: string[]) =>
        parseUri(
          `${base.toString().replace(/\/+$/, "")}/${parts.map(encodeURIComponent).join("/")}`,
        ),
    },
    workspace: {
      workspaceFolders: [],
      getWorkspaceFolder: () => undefined,
      createFileSystemWatcher: () => ({
        onDidCreate: (listener: (uri: unknown) => void) => {
          created.push(listener);
          return { dispose() {} };
        },
        onDidChange: () => ({ dispose() {} }),
        onDidDelete: () => ({ dispose() {} }),
        dispose() {},
      }),
      onDidRenameFiles: (listener: (event: unknown) => void) => {
        renamed.push(listener);
        return { dispose() {} };
      },
      fs: {
        async readDirectory(uri: { path: string }) {
          return tree[uri.path] ?? [];
        },
        async stat(uri: { path: string }) {
          const type = uri.path in tree ? FileType.Directory : FileType.File;
          return { type, mtime: 1, size: 1 };
        },
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  return {
    watch(limit: number) {
      const events: string[] = [];
      system.watch(
        "file:///repo",
        (event) =>
          events.push(
            event.type === "delete"
              ? `delete ${event.path}`
              : `${event.type} ${event.file.path}`,
          ),
        limit,
      );
      return events;
    },
    created: (uri: string) => created.at(-1)!(parseUri(uri)),
    renamed: (oldUri: string, newUri: string) =>
      renamed.at(-1)!({
        files: [{ oldUri: parseUri(oldUri), newUri: parseUri(newUri) }],
      }),
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

function notesIn(count: number): [string, number][] {
  return Array.from({ length: count }, (_, n) => [`n${n}.md`, 1]);
}

test("vault-system's watchFolder reports a change directly in its folder, not below it, until disposed", () => {
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const patterns: { base: string; pattern: string }[] = [];
  const emitters: (() => void)[] = [];
  let disposed = 0;
  const subscription = (listener: () => void) => {
    emitters.push(listener);
    return {
      dispose() {
        disposed++;
      },
    };
  };
  const { createVaultSystem } = loadVaultSystem({
    RelativePattern: class {
      constructor(base: { toString(): string }, pattern: string) {
        patterns.push({ base: base.toString(), pattern });
      }
    },
    Uri: { parse: parseUri },
    workspace: {
      workspaceFolders: [],
      getConfiguration: () => ({ get: () => undefined }),
      createFileSystemWatcher: () => ({
        onDidCreate: subscription,
        onDidChange: subscription,
        onDidDelete: subscription,
        dispose() {
          disposed++;
        },
      }),
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  let fired = 0;
  const stop = system.watchFolder("file:///Downloads", () => {
    fired++;
  });
  assert.deepEqual(patterns, [{ base: "file:///Downloads", pattern: "*" }]);
  for (const emit of emitters) {
    emit();
  }
  assert.equal(fired, 3, "a create, a change and a delete each report once");
  stop();
  assert.equal(
    disposed,
    4,
    "the watcher and its three subscriptions are disposed",
  );
});

test("vault-system's watch reports at most the limit of the files of a folder created in", async () => {
  const folders = watchedFolders({ "/repo/big": notesIn(8) });
  const events = folders.watch(5);

  folders.created("file:///repo/big");
  await settled();

  assert.deepEqual(
    events,
    [0, 1, 2, 3, 4].map((n) => `create big/n${n}.md`),
  );
});

test("vault-system's watch drops what a folder rename's walk left behind under the old name", async () => {
  const folders = watchedFolders({
    "/repo/new": notesIn(8),
    "/repo/small": notesIn(2),
  });
  const events = folders.watch(5);

  folders.renamed("file:///repo/old", "file:///repo/new");
  await settled();
  assert.equal(events.length, 6);
  assert.equal(events[0], "rename new/n0.md");
  assert.equal(events.at(-1), "delete old", "the files the walk never reached");

  events.length = 0;
  folders.renamed("file:///repo/before", "file:///repo/small");
  await settled();
  assert.deepEqual(events, ["rename small/n0.md", "rename small/n1.md"]);
});

test("vault-system reports the files of a folder that appears as one change", async () => {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 };
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const created: ((uri: unknown) => void)[] = [];
  const disposable = () => ({ dispose() {} });
  const { createVaultSystem } = loadVaultSystem({
    FileType,
    RelativePattern: class {},
    Uri: {
      parse: parseUri,
      joinPath: (base: { toString(): string }, name: string) =>
        parseUri(`${base.toString()}/${name}`),
    },
    workspace: {
      getWorkspaceFolder: () => undefined,
      createFileSystemWatcher: () => ({
        onDidCreate: (listener: (uri: unknown) => void) => {
          created.push(listener);
          return disposable();
        },
        onDidChange: disposable,
        onDidDelete: disposable,
        dispose() {},
      }),
      onDidRenameFiles: disposable,
      fs: {
        async readDirectory() {
          return [
            ["a.md", FileType.File],
            ["b.md", FileType.File],
          ];
        },
        async stat(uri: { path: string }) {
          const type = uri.path.endsWith(".md")
            ? FileType.File
            : FileType.Directory;
          return { type, mtime: 1, size: 1 };
        },
      },
    },
  });
  const system = createVaultSystem(
    { storageUri: undefined } as never,
    fakeConfiguration(),
  );
  const batches: string[][] = [];
  let open: string[] | undefined;
  system.watch(
    "file:///repo",
    (event) => {
      if (event.type !== "delete") {
        open?.push(event.file.path);
      }
    },
    undefined,
    (deliver) => {
      batches.push((open = []));
      deliver();
      open = undefined;
    },
  );

  created[0]!(parseUri("file:///repo/moved"));
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(batches, [["moved/a.md", "moved/b.md"]]);
});
