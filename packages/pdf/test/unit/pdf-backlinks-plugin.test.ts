/**
 * Plugin pdfBacklinks, run as written against a fake VS Code: which notes'
 * links reach which open viewer.
 */
import type { PdfVaults } from "../../src/extension/plugins/services";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { test } from "node:test";
import * as backlinkNoteUri from "../../src/shared/backlink-note-uri";
import * as markdownScan from "../../src/shared/markdown-scan";
import * as backlinkIndex from "../../src/shared/pdf-backlink-index";
import { loadModule } from "./support/load-module";

class Uri {
  constructor(readonly path: string) {}
  static parse(value: string): Uri {
    return new Uri(new URL(value).pathname);
  }
  static joinPath(base: Uri, ...parts: string[]): Uri {
    return new Uri(path.posix.join(base.path, ...parts));
  }
  get scheme(): string {
    return "file";
  }
  get fsPath(): string {
    return this.path;
  }
  toString(): string {
    return `file://${this.path}`;
  }
}

class RelativePattern {
  constructor(
    readonly base: Uri,
    readonly pattern: string,
  ) {}
}

interface FakeNote {
  path: string;
  text: string;
}

interface FakePanel {
  uri: Uri;
  backlinks: { set(hits: unknown[]): void };
  /** Every `hits` the viewer was given, oldest first. */
  received: backlinkIndex.PdfBacklinkHit[][];
}

/** The workspace folders `/A` and `/B`, with `papers/a.pdf` in both. */
function launch(options: {
  folders?: string[];
  vaults?: string[];
  pdfVaults?: PdfVaults;
  noteOpener?: {
    open(uri: string, offset: number, column?: number): Promise<boolean>;
  };
  /** Editor groups, each the notes it has tabs for. */
  /** Each group shows the last of its notes. */
  groups?: { viewColumn: number; notes: string[] }[];
  notes: FakeNote[];
  files: string[];
  viewers: string[];
  /** One entry per `stat`, in order: it waits for the entry before answering. */
  statGates?: Promise<void>[];
  /**
   * One entry per `readFile`, in order: the read takes its bytes when it
   * starts, and answers only after the entry opens (an older read finishing late).
   */
  readGates?: Promise<void>[];
  /** The `files.exclude` setting of each workspace folder, by its path. */
  filesExclude?: Record<string, unknown>;
  /** When set, every file read waits for it, so reads stay in flight. */
  readGate?: Promise<void>;
}) {
  const folders = (options.folders ?? ["/A", "/B"]).map((folder) => ({
    uri: new Uri(folder),
    name: folder.slice(1),
  }));
  const folderOf = (uri: Uri) =>
    folders
      .filter(
        (folder) =>
          uri.path === folder.uri.path ||
          uri.path.startsWith(`${folder.uri.path}/`),
      )
      .sort((a, b) => b.uri.path.length - a.uri.path.length)[0];
  const saved: ((document: unknown) => void)[] = [];
  const watched: Record<
    "create" | "change" | "delete",
    ((uri: Uri) => void)[]
  > = { create: [], change: [], delete: [] };
  const foldersChanged: ((event: {
    added: unknown[];
    removed: unknown[];
  }) => void)[] = [];
  const texts = new Map(options.notes.map((note) => [note.path, note.text]));
  const gates = [...(options.statGates ?? [])];
  const readGates = [...(options.readGates ?? [])];
  const searches: { folder: string; glob: string; exclude: unknown }[] = [];
  const vscode = {
    Uri,
    RelativePattern,
    window: {
      tabGroups: {
        all: (options.groups ?? []).map(({ viewColumn, notes }) => ({
          viewColumn,
          tabs: notes.map((note) => ({ input: { uri: new Uri(note) } })),
          activeTab: { input: { uri: new Uri(notes.at(-1)!) } },
        })),
      },
    },
    FileType: { File: 1, Directory: 2 },
    workspace: {
      workspaceFolders: folders,
      getWorkspaceFolder: folderOf,
      asRelativePath: (uri: Uri) =>
        folderOf(uri)
          ? uri.path.slice(folderOf(uri)!.uri.path.length + 1)
          : uri.path,
      onDidSaveTextDocument: (listener: (document: unknown) => void) => {
        saved.push(listener);
        return { dispose: () => undefined };
      },
      onDidChangeWorkspaceFolders: (
        listener: (event: { added: unknown[]; removed: unknown[] }) => void,
      ) => {
        foldersChanged.push(listener);
        return { dispose: () => undefined };
      },
      createFileSystemWatcher: () => ({
        onDidCreate: (listener: (uri: Uri) => void) => {
          watched.create.push(listener);
          return { dispose: () => undefined };
        },
        onDidChange: (listener: (uri: Uri) => void) => {
          watched.change.push(listener);
          return { dispose: () => undefined };
        },
        onDidDelete: (listener: (uri: Uri) => void) => {
          watched.delete.push(listener);
          return { dispose: () => undefined };
        },
        dispose: () => undefined,
      }),
      getConfiguration: (section: string, uri: Uri) => ({
        get: (key: string) =>
          section === "files" && key === "exclude"
            ? options.filesExclude?.[uri.path]
            : undefined,
      }),
      findFiles: async (include: RelativePattern, exclude: unknown) => {
        searches.push({
          folder: include.base.path,
          glob: include.pattern,
          exclude,
        });
        return options.notes
          .filter((note) => note.path.startsWith(`${include.base.path}/`))
          .map((note) => new Uri(note.path));
      },
      fs: {
        readFile: async (uri: Uri) => {
          const bytes = Buffer.from(texts.get(uri.path) ?? "");
          await readGates.shift();
          return bytes;
        },
        stat: async (uri: Uri) => {
          if (uri.path.endsWith("/.obsidian")) {
            return {
              type: options.vaults?.includes(path.posix.dirname(uri.path))
                ? 2
                : 0,
            };
          }
          await gates.shift();
          if (!options.files.includes(uri.path)) {
            throw new Error("FileNotFound");
          }
          return { type: 1 };
        },
      },
    },
  };
  const workspaceFiles = loadModule(
    new URL("../../src/extension/workspace-files.ts", import.meta.url),
    { vscode },
  );
  const noteReads = loadModule(
    new URL(
      "../../src/extension/plugins/pdfBacklinks/note-reads.ts",
      import.meta.url,
    ),
    {},
  );
  const lookup = loadModule(
    new URL(
      "../../src/extension/plugins/pdfBacklinks/lookup.ts",
      import.meta.url,
    ),
    {
      vscode,
      "../../../shared/pdf-backlink-index": backlinkIndex,
      "../../workspace-files": workspaceFiles,
    },
  );
  const openNote = loadModule(
    new URL(
      "../../src/extension/plugins/pdfBacklinks/open-note.ts",
      import.meta.url,
    ),
    { vscode, "../../../shared/backlink-note-uri": backlinkNoteUri },
  );
  const { pdfBacklinksPlugin } = loadModule(
    new URL(
      "../../src/extension/plugins/pdfBacklinks/plugin.ts",
      import.meta.url,
    ),
    {
      vscode,
      "node:crypto": crypto,
      "./open-note": openNote,
      "../../../shared/markdown-scan": markdownScan,
      "../../../shared/pdf-backlink-index": backlinkIndex,
      "../../workspace-files": workspaceFiles,
      "./manifest": { default: { id: "pdfBacklinks" } },
      "./note-reads": noteReads,
      "./lookup": lookup,
    },
  ) as { pdfBacklinksPlugin: { apply(ctx: unknown): void } };
  const panels: FakePanel[] = options.viewers.map((viewer) => {
    const panel: FakePanel = {
      uri: new Uri(viewer),
      received: [],
      backlinks: {
        set: (hits) => panel.received.push(hits as never),
      },
    };
    return panel;
  });
  const owned: { dispose(): void }[] = [];
  const openListeners: ((panel: FakePanel) => void)[] = [];
  const reads: string[] = [];
  const inFlight = { now: 0, peak: 0 };
  const readFile = vscode.workspace.fs.readFile;
  vscode.workspace.fs.readFile = async (uri: Uri) => {
    reads.push(uri.path);
    inFlight.now += 1;
    inFlight.peak = Math.max(inFlight.peak, inFlight.now);
    try {
      if (options.readGate) {
        await options.readGate;
      }
      return await readFile(uri);
    } finally {
      inFlight.now -= 1;
    }
  };
  let click!: (
    panel: unknown,
    message: { noteUri: string; linkOffset: number },
  ) => Promise<void>;
  let providedIndex!: Pick<backlinkIndex.PdfBacklinkIndex, "hitsFor">;
  pdfBacklinksPlugin.apply({
    logger: {
      warn: (message: string, error: unknown) =>
        assert.fail(message + String(error)),
    },
    pdfVaults: options.pdfVaults ?? {
      sources: async () => undefined,
      onChange: () => () => {},
    },
    effect: (start: () => () => void) => owned.push({ dispose: start() }),
    pdfPanels: {
      all: panels,
      onDidOpen: (listener: (panel: FakePanel) => void) => {
        openListeners.push(listener);
        return { dispose: () => undefined };
      },
      handle: (_type: string, handler: typeof click) => {
        click = handler;
        return { dispose: () => undefined };
      },
    },
    pdfNoteOpener: options.noteOpener,
    provide: (_service: string, index: backlinkIndex.PdfBacklinkIndex) => {
      providedIndex = index;
    },
    own: (item: { dispose(): void }) => {
      owned.push(item);
      return item;
    },
  });
  return {
    panels,
    index: providedIndex,
    /** The reader clicks a backlink overlay. */
    clickBacklink: (note: string, linkOffset: number) =>
      click(undefined, { noteUri: `file://${note}`, linkOffset }),
    searches,
    reads,
    inFlight,
    /** A PDF opens in a new viewer. */
    open: (viewer: string) => {
      const panel: FakePanel = {
        uri: new Uri(viewer),
        received: [],
        backlinks: { set: (hits) => panel.received.push(hits as never) },
      };
      panels.push(panel);
      for (const listener of openListeners) {
        listener(panel);
      }
      return panel;
    },
    /** Save a note with new text, as VS Code reports it. */
    save: (note: FakeNote) => {
      texts.set(note.path, note.text);
      for (const listener of saved) {
        listener({ uri: new Uri(note.path), getText: () => note.text });
      }
    },
    changeOnDisk: (note: FakeNote) => {
      texts.set(note.path, note.text);
      for (const listener of watched.change) {
        listener(new Uri(note.path));
      }
    },
    addFolder: (folder: string, notes: FakeNote[]) => {
      for (const note of notes) {
        texts.set(note.path, note.text);
        options.notes.push(note);
      }
      const added = { uri: new Uri(folder), name: folder.slice(1) };
      folders.push(added);
      for (const listener of foldersChanged) {
        listener({ added: [added], removed: [] });
      }
    },
    removeFolder: (path: string) => {
      const at = folders.findIndex((folder) => folder.uri.path === path);
      assert.ok(at >= 0);
      const removed = folders.splice(at, 1);
      for (const listener of foldersChanged) {
        listener({ added: [], removed });
      }
    },
    deleteNote: (path: string) => {
      texts.delete(path);
      for (const listener of watched.delete) {
        listener(new Uri(path));
      }
    },
    stop: () => owned.forEach((item) => item.dispose()),
  };
}

async function settle(): Promise<void> {
  for (let tick = 0; tick < 40; tick++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  // Pushes wait for changes to stop coming (`PUSH_DELAY_MS`).
  await new Promise((resolve) => setTimeout(resolve, 300));
  for (let tick = 0; tick < 40; tick++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const summary = (panel: FakePanel) =>
  (panel.received.at(-1) ?? []).map((hit) => [hit.noteUri, hit.page]);

test("in a multi-root workspace a note's link reaches only its own folder's PDF", async () => {
  const app = launch({
    notes: [
      { path: "/A/notes/n.md", text: "[x](papers/a.pdf#page=1)" },
      { path: "/B/notes/n.md", text: "[y](papers/a.pdf#page=2)" },
    ],
    files: ["/A/papers/a.pdf", "/B/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf", "/B/papers/a.pdf"],
  });
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 1]]);
  assert.deepEqual(summary(app.panels[1]!), [["file:///B/notes/n.md", 2]]);
});

test("a foldered link reaches the vault-root PDF, and the note's folder only without one", async () => {
  const notes = [{ path: "/A/notes/n.md", text: "[x](papers/a.pdf#page=3)" }];
  const both = launch({
    notes,
    files: ["/A/papers/a.pdf", "/A/notes/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf", "/A/notes/papers/a.pdf"],
  });
  await settle();
  assert.deepEqual(summary(both.panels[0]!), [["file:///A/notes/n.md", 3]]);
  assert.deepEqual(summary(both.panels[1]!), []);

  const beside = launch({
    notes,
    files: ["/A/notes/papers/a.pdf"],
    viewers: ["/A/notes/papers/a.pdf"],
  });
  await settle();
  assert.deepEqual(summary(beside.panels[0]!), [["file:///A/notes/n.md", 3]]);
});

function gate(): { opens: Promise<void>; open: () => void } {
  let open!: () => void;
  const opens = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opens, open };
}

const NOTE = { path: "/A/notes/n.md", text: "[x](papers/a.pdf#page=1)" };

test("a push that finishes late does not overwrite a newer one", async () => {
  const slow = gate();
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [],
    viewers: ["/A/notes/papers/a.pdf"],
    // The first look for the vault-root file (the scan's push) is slow.
    statGates: [slow.opens],
  });
  await settle();
  app.save({ ...NOTE, text: "[x](papers/a.pdf#page=2)" });
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 2]]);
  const received = app.panels[0]!.received.length;
  slow.open();
  await settle();
  assert.equal(
    app.panels[0]!.received.length,
    received,
    "the old push is dropped",
  );
});

test("a push that finishes after the plugin stopped posts nothing", async () => {
  const slow = gate();
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [],
    viewers: ["/A/notes/papers/a.pdf"],
    statGates: [slow.opens],
  });
  await settle();
  const received = app.panels[0]!.received.length;
  app.stop();
  slow.open();
  await settle();
  assert.equal(app.panels[0]!.received.length, received);
});

test("an older read that finishes after a save does not undo the save", async () => {
  const slow = gate();
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [],
    viewers: ["/A/notes/papers/a.pdf"],
    // The scan's read of the note holds the bytes it had before the save.
    readGates: [slow.opens],
  });
  await settle();
  app.save({ ...NOTE, text: "[x](papers/a.pdf#page=2)" });
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 2]]);
  slow.open();
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 2]]);
});

test("an older read that finishes after a delete does not bring the note back", async () => {
  const slow = gate();
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [],
    viewers: ["/A/notes/papers/a.pdf"],
    readGates: [slow.opens],
  });
  await settle();
  app.deleteNote(NOTE.path);
  await settle();
  assert.deepEqual(summary(app.panels[0]!), []);
  slow.open();
  await settle();
  assert.deepEqual(summary(app.panels[0]!), []);
});

test("no note is read until a PDF opens", async () => {
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [],
    viewers: [],
  });
  await settle();
  assert.deepEqual(app.searches, []);
  assert.deepEqual(app.reads, []);
  const panel = app.open("/A/notes/papers/a.pdf");
  await settle();
  assert.equal(app.searches.length, 1);
  assert.deepEqual(summary(panel), [["file:///A/notes/n.md", 1]]);
});

test("a saved note is indexed once, and one without PDF links pushes nothing", async () => {
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [],
    viewers: ["/A/notes/papers/a.pdf"],
  });
  await settle();
  const pushes = app.panels[0]!.received.length;
  app.save({ path: "/A/notes/plain.md", text: "no links here" });
  app.save({ path: "/A/notes/plain.md", text: "still none" });
  await settle();
  assert.equal(app.panels[0]!.received.length, pushes);
  // The same text again (the watcher's change after a save) is not new.
  app.save({ ...NOTE, text: "[x](papers/a.pdf#page=5)" });
  app.save({ ...NOTE, text: "[x](papers/a.pdf#page=5)" });
  await settle();
  assert.equal(app.panels[0]!.received.length, pushes + 1);
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 5]]);
});

test("each requested folder is searched for .md and .markdown, keeping its own files.exclude", async () => {
  const app = launch({
    notes: [],
    files: [],
    viewers: ["/A/papers/a.pdf", "/B/papers/a.pdf"],
    filesExclude: {
      "/A": { "**/.git": true, "**/drafts": true, "**/shown": false },
      "/B": { "**/gen": { when: "$(basename).ts" } },
    },
  });
  await settle();
  assert.deepEqual(app.searches, [
    {
      folder: "/A",
      glob: "**/*.{md,markdown}",
      exclude: "{**/node_modules/**,**/.git/**,**/.git,**/drafts}",
    },
    {
      folder: "/B",
      glob: "**/*.{md,markdown}",
      exclude: "{**/node_modules/**,**/.git/**}",
    },
  ]);
});

test("a .markdown note is indexed from the scan and when saved", async () => {
  const scanned = { path: "/A/notes/scanned.markdown", text: NOTE.text };
  const app = launch({
    folders: ["/A"],
    notes: [scanned],
    files: ["/A/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
  });
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [
    ["file:///A/notes/scanned.markdown", 1],
  ]);
  app.save({
    path: "/A/notes/saved.markdown",
    text: "[y](papers/a.pdf#page=4)",
  });
  await settle();
  assert.deepEqual(
    summary(app.panels[0]!).map(([, page]) => page),
    [1, 4],
  );
});

test("a burst of watcher events reads at most 40 notes at a time, and every note is still indexed", async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const app = launch({
    folders: ["/A"],
    notes: [],
    files: ["/A/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
    readGate: gate,
  });
  await settle();
  const burst = 300;
  for (let i = 0; i < burst; i++) {
    app.changeOnDisk({
      path: `/A/notes/burst-${i}.md`,
      text: `[x](papers/a.pdf#page=${i + 1})`,
    });
  }
  await settle();
  assert.equal(
    app.inFlight.peak,
    40,
    "the burst fills the read limit, no more",
  );
  open();
  await settle();
  assert.equal(app.reads.length, burst);
  assert.equal(summary(app.panels[0]!).length, burst);
});

test("a read queued for a note's old folder does not hide a change made after that folder was removed", async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const app = launch({
    folders: ["/A", "/A/B"],
    notes: [],
    files: ["/A/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
    readGate: gate,
  });
  await settle();
  // Fill the read limit, so the nested note's read waits behind it.
  for (let i = 0; i < 40; i++) {
    app.changeOnDisk({ path: `/A/blockers/${i}.md`, text: "" });
  }
  app.changeOnDisk({ path: "/A/B/n.md", text: "[x](papers/a.pdf#page=9)" });
  app.removeFolder("/A/B");
  app.changeOnDisk({ path: "/A/B/n.md", text: "[x](papers/a.pdf#page=9)" });
  open();
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/B/n.md", 9]]);
});

test("a note the scan leaves out (a dependency's, or one files.exclude hides) is not read or indexed when the file watcher or a save reports it", async () => {
  const app = launch({
    folders: ["/A"],
    notes: [],
    files: ["/A/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
    filesExclude: { "/A": { "**/drafts": true, "**/*.tmp.md": true } },
  });
  await settle();
  const link = (page: number) => `[x](papers/a.pdf#page=${page})`;
  app.changeOnDisk({ path: "/A/node_modules/pkg/README.md", text: link(1) });
  app.changeOnDisk({ path: "/A/drafts/n.md", text: link(2) });
  app.changeOnDisk({ path: "/A/drafts/deeper/n.md", text: link(3) });
  app.changeOnDisk({ path: "/A/notes/scratch.tmp.md", text: link(4) });
  app.save({ path: "/A/node_modules/pkg/CHANGELOG.md", text: link(5) });
  app.save({ path: "/A/drafts/saved.md", text: link(6) });
  await settle();
  assert.deepEqual(app.reads, []);
  assert.deepEqual(summary(app.panels[0]!), []);
  app.changeOnDisk({ path: "/A/notes/n.md", text: link(7) });
  app.changeOnDisk({ path: "/A/draftsman.md", text: link(8) });
  await settle();
  // Marker checks for notes in different directories may finish in either order.
  assert.deepEqual(app.reads.sort(), ["/A/draftsman.md", "/A/notes/n.md"]);
  assert.deepEqual(
    summary(app.panels[0]!)
      .map(([, page]) => page)
      .sort(),
    [7, 8],
  );
});

test("the notes of a workspace folder added later are scanned, and only that folder is searched", async () => {
  const app = launch({
    folders: ["/A"],
    notes: [],
    files: ["/B/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
  });
  await settle();
  assert.deepEqual(
    app.searches.map((search) => search.folder),
    ["/A"],
  );
  app.addFolder("/B", [
    { path: "/B/notes/n.md", text: "[x](papers/a.pdf#page=4)" },
  ]);
  const panel = app.open("/B/papers/a.pdf");
  await settle();
  assert.deepEqual(
    app.searches.map((search) => search.folder),
    ["/A", "/B"],
  );
  assert.deepEqual(summary(panel), [["file:///B/notes/n.md", 4]]);
});

test("removing a nested workspace folder restores backlinks under the enclosing folder", async () => {
  const pdf = "/A/notes/papers/a.pdf";
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: [pdf],
    viewers: [pdf],
  });
  await settle();
  const expected = [["file:///A/notes/n.md", 1]];
  assert.deepEqual(summary(app.panels[0]!), expected);
  app.addFolder("/A/notes", []);
  await settle();
  assert.deepEqual(summary(app.panels[0]!), expected);
  app.removeFolder("/A/notes");
  const reopened = app.open(pdf);
  await settle();
  assert.deepEqual(summary(reopened), expected);
});

for (const event of ["save", "changeOnDisk"] as const) {
  test(`${event} keeps an indexed note's backlinks current after exclusion`, async () => {
    const filesExclude: Record<string, unknown> = {};
    const app = launch({
      folders: ["/A"],
      notes: [NOTE],
      files: ["/A/papers/a.pdf"],
      viewers: ["/A/papers/a.pdf"],
      filesExclude,
    });
    await settle();
    const panel = app.panels[0]!;
    assert.deepEqual(summary(panel), [["file:///A/notes/n.md", 1]]);
    filesExclude["/A"] = { "**/notes": true };
    app[event]({ ...NOTE, text: "link removed" });
    await settle();
    assert.deepEqual(summary(panel), []);
    app[event]({ ...NOTE, text: "[x](papers/a.pdf#page=2)" });
    await settle();
    assert.deepEqual(summary(panel), [["file:///A/notes/n.md", 2]]);
  });
}

test("deleting a previously indexed note clears its backlink after its folder is excluded", async () => {
  const filesExclude: Record<string, unknown> = {};
  const app = launch({
    folders: ["/A"],
    notes: [NOTE],
    files: ["/A/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
    filesExclude,
  });
  await settle();
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 1]]);
  filesExclude["/A"] = { "**/notes": true };
  app.deleteNote(NOTE.path);
  await settle();
  assert.deepEqual(summary(app.panels[0]!), []);
});

test("removing the only folder that contains a note evicts its backlinks", async () => {
  const app = launch({
    folders: ["/A", "/B"],
    notes: [NOTE, { ...NOTE, path: "/B/n.md" }],
    files: [],
    viewers: ["/A/papers/a.pdf", "/B/a.pdf"],
  });
  await settle();
  const citations = (folder: string) =>
    app.index.hitsFor(
      { folder: "file:///" + folder, path: "papers/a.pdf" },
      async () => true,
    );
  assert.equal((await citations("A")).length, 1);
  app.removeFolder("/A");
  await settle();
  assert.equal((await citations("A")).length, 0);
  assert.equal((await citations("B")).length, 1);
});

test("the nearest vault owns a PDF and its notes, with no retry at the workspace root", async () => {
  const app = launch({
    folders: ["/A"],
    vaults: ["/A/v", "/A/v/child"],
    notes: [
      { path: "/A/v/child/notes/n.md", text: "[x](/p.pdf#page=2)" },
      { path: "/A/v/n.md", text: "[x](/p.pdf#page=3)" },
      { path: "/A/n.md", text: "[x](/p.pdf#page=4)" },
    ],
    files: ["/A/p.pdf", "/A/v/p.pdf", "/A/v/child/p.pdf"],
    viewers: ["/A/p.pdf", "/A/v/p.pdf", "/A/v/child/p.pdf"],
  });
  await settle();
  assert.deepEqual(app.panels.map(summary), [
    [["file:///A/n.md", 4]],
    [["file:///A/v/n.md", 3]],
    [["file:///A/v/child/notes/n.md", 2]],
  ]);
  app.save({ path: "/A/v/child/notes/n.md", text: "[x](/p.pdf#page=8)" });
  await settle();
  assert.deepEqual(summary(app.panels[2]!), [
    ["file:///A/v/child/notes/n.md", 8],
  ]);
  app.stop();
});

test("a ready vault supplies live overlays and MCP citations without a workspace scan", async () => {
  let notify: (() => void) | undefined;
  let page = 2;
  const app = launch({
    vaults: ["/A/v", "/A/v/other"],
    notes: [NOTE],
    files: ["/A/v/p.pdf"],
    viewers: ["/A/v/p.pdf"],
    pdfVaults: {
      async sources(folder, path) {
        assert.equal(folder, "file:///A/v");
        assert.equal(path, "p.pdf");
        if (!page) {
          return [];
        }
        const links = [
          { target: `/p.pdf#page=${page}#:~:text=quoted`, linkOffset: 15 },
        ];
        return [
          { noteUri: "file:///A/v/notes/n.md", links },
          { noteUri: "file:///A/v/other/n.md", links },
        ];
      },
      onChange(listener) {
        notify = listener;
        return () => {
          notify = undefined;
        };
      },
    },
  });
  await settle();
  assert.deepEqual(app.searches, []);
  assert.deepEqual(app.reads, []);
  const panel = app.panels[0]!;
  assert.deepEqual(summary(panel), [["file:///A/v/notes/n.md", 2]]);
  const [hit] = await app.index.hitsFor(
    { folder: "file:///A", path: "v/p.pdf" },
    async () => true,
  );
  assert.equal(hit?.linkOffset, 15);
  assert.equal(hit?.pdfKey, "p.pdf");
  assert.equal(hit?.notePath, "v/notes/n.md");
  assert.equal(hit?.textFragment?.textStart, "quoted");
  page = 0;
  notify!();
  await settle();
  assert.deepEqual(summary(panel), []);
  assert.deepEqual(app.searches, []);
  app.stop();
  assert.equal(notify, undefined);
});

test("a ready vault's links in the spec form, as Copy Link for Notes writes them, name their passages", async () => {
  const targets = [
    "/p.pdf#page=2:~:text=Scaled%20dot%2Dproduct%20attention",
    "/p.pdf#page=2:~:text=将一个查询和一组,性函数计算得出。",
    "/p.pdf#page=3:~:text=the%20context-,Attention%20is,all%20you%20need",
    "/p.pdf#page=4#:~:text=older%20links%20still%20read",
    '/p.pdf#page=5:~:text=He%20said%20"no"%20*bold*%20[1]%20$x$!',
    "/p.pdf#page=6",
  ];
  const app = launch({
    vaults: ["/A/v"],
    notes: [NOTE],
    files: ["/A/v/p.pdf"],
    viewers: ["/A/v/p.pdf"],
    pdfVaults: {
      sources: async () => [
        {
          noteUri: "file:///A/v/notes/n.md",
          links: targets.map((target, index) => ({
            target,
            linkOffset: index * 10,
          })),
        },
      ],
      onChange: () => () => {},
    },
  });
  await settle();
  const hits = await app.index.hitsFor(
    { folder: "file:///A", path: "v/p.pdf" },
    async () => true,
  );
  assert.deepEqual(
    hits.map(({ page, textFragment }) => [page, textFragment]),
    [
      [2, { textStart: "Scaled dot-product attention" }],
      [2, { textStart: "将一个查询和一组", textEnd: "性函数计算得出。" }],
      [
        3,
        {
          prefix: "the context",
          textStart: "Attention is",
          textEnd: "all you need",
        },
      ],
      [4, { textStart: "older links still read" }],
      [5, { textStart: 'He said "no" *bold* [1] $x$!' }],
      [6, undefined],
    ],
  );
  app.stop();
});

test("the shared lookup takes a dirty note's saved links without scanning other files", async () => {
  const app = launch({
    notes: [NOTE, { path: "/A/other.md", text: "" }],
    files: ["/A/papers/a.pdf"],
    viewers: ["/A/papers/a.pdf"],
    pdfVaults: {
      sources: async () => [{ noteUri: "file:///A/notes/n.md" }],
      onChange: () => () => {},
    },
  });
  await settle();
  assert.deepEqual(app.searches, []);
  assert.deepEqual(app.reads, [NOTE.path]);
  assert.deepEqual(summary(app.panels[0]!), [["file:///A/notes/n.md", 1]]);
  app.stop();
});

test("a clicked backlink opens its note where it already shows, else beside the PDF", async () => {
  const opened: unknown[][] = [];
  const app = launch({
    notes: [],
    files: [],
    viewers: [],
    groups: [
      { viewColumn: 1, notes: ["/A/shown.md", "/A/behind.md", "/A/pdf.pdf"] },
      { viewColumn: 2, notes: ["/A/shown.md"] },
    ],
    noteOpener: {
      open: async (...args) => {
        opened.push(args);
        return true;
      },
    },
  });
  await app.clickBacklink("/A/shown.md", 7);
  await app.clickBacklink("/A/behind.md", 3);
  await app.clickBacklink("/A/other.md", 0);
  assert.deepEqual(opened, [
    ["file:///A/shown.md", 7, 2],
    ["file:///A/behind.md", 3, 1],
    ["file:///A/other.md", 0, undefined],
  ]);
  app.stop();
});
