import { collectNotes } from "../../../src/plugins/graph/collect";
import test from "node:test";
import assert from "node:assert/strict";
import { OVERLAY_DELAY_MS } from "../../../src/plugins/vault/delays";
import { VaultIndexer } from "../../../src/plugins/vault/indexer";
import { Snapshot } from "../../../src/plugins/vault/snapshot";
import {
  MemoryFileSystem,
  MemoryStore,
  indexerOptions,
  wait,
} from "./memory-fs";

const counts = (map: ReadonlyMap<string, number>) => Object.fromEntries(map);

test("cold start lists, parses each note once, resolves links and saves a snapshot", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "[[B]] ![[pic.png]]",
    "B.md": "#tag",
    "pic.png": "",
  });
  const store = new MemoryStore();
  let resolved = 0;
  const options = indexerOptions(fs, { store, onResolved: () => resolved++ });
  const indexer = new VaultIndexer(options);
  await indexer.settled();
  assert.equal(options.parses(), 2);
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), {
    "B.md": 1,
    "pic.png": 1,
  });
  assert.deepEqual(counts(indexer.index.tags()), { tag: 1 });
  assert.ok(resolved >= 1);
  await wait();
  const snapshot = new Snapshot();
  await snapshot.load(store);
  assert.deepEqual(Object.keys(snapshot.files).sort(), [
    "A.md",
    "B.md",
    "pic.png",
  ]);
  assert.equal(Object.keys(snapshot.metadata).length, 2);
  await indexer.dispose();
});

test("warm start serves the snapshot before listing and re-reads only changed notes", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "[[B]]",
    "B.md": "",
    "C.md": "[[A]]",
  });
  const store = new MemoryStore();
  const first = new VaultIndexer(indexerOptions(fs, { store }));
  await first.settled();
  await first.dispose();

  fs.put("C.md", "[[B]] changed");
  let release!: () => void;
  fs.gate = new Promise((resolve) => (release = resolve));
  fs.reads = 0;
  const options = indexerOptions(fs, { store });
  const second = new VaultIndexer(options);
  await second.ready;
  assert.deepEqual(
    counts(second.index.resolvedLinks("A.md")),
    { "B.md": 1 },
    "usable before listing",
  );
  release();
  await second.settled();
  assert.equal(fs.reads, 1, "only C.md is read again");
  assert.equal(options.parses(), 1);
  assert.deepEqual(counts(second.index.resolvedLinks("C.md")), { "B.md": 1 });
  await second.dispose();
});

test("file events keep the index current; a rename keeps metadata without reading", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "[[New]] [[Moved]]",
    "B.md": "[[A]]",
  });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  fs.create("New.md", "[[A]]");
  await indexer.settled();
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), {
    "New.md": 1,
  });
  assert.deepEqual(
    indexer.index.backlinks("A.md").map((link) => link.path),
    ["B.md", "New.md"],
  );

  const reads = fs.reads;
  fs.rename("B.md", "Moved.md");
  await indexer.settled();
  assert.equal(fs.reads, reads, "renamed note is not read again");
  assert.deepEqual(counts(indexer.index.resolvedLinks("Moved.md")), {
    "A.md": 1,
  });
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), {
    "New.md": 1,
    "Moved.md": 1,
  });

  fs.change("New.md", "no links");
  await indexer.settled();
  assert.deepEqual(
    indexer.index.backlinks("A.md").map((link) => link.path),
    ["Moved.md"],
  );

  fs.delete("New.md");
  await indexer.settled();
  assert.deepEqual(counts(indexer.index.unresolvedLinks("A.md")), { New: 1 });
  await indexer.dispose();
});

test("an open note is indexed from its unsaved text until it closes", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "", "C.md": "" });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  indexer.setOverlay("A.md", () => "[[C]]");
  indexer.setOverlay("A.md", () => "[[C]] [[C]]");
  await wait();
  await indexer.settled();
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), { "C.md": 2 });
  indexer.clearOverlay("A.md");
  await indexer.settled();
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), { "B.md": 1 });
  await indexer.dispose();
});

test("an open note's text is read once when the typing pause ends, not at each keystroke", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "", "C.md": "" });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  let reads = 0;
  let typed = "[[B]]";
  const text = () => {
    reads++;
    return typed;
  };
  for (const next of ["[[B]] a", "[[B]] ab", "[[C]]"]) {
    typed = next;
    indexer.setOverlay("A.md", text);
  }
  assert.equal(reads, 0);
  await wait();
  await indexer.settled();
  // The latest text is what the index took.
  assert.equal(reads, 1);
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), { "C.md": 1 });
  await indexer.dispose();
});

test("excluded files: regular expressions work, globs only from VS Code settings, a bad pattern is reported once", async () => {
  const notes = {
    "Archive/Old.md": "",
    "Boards/Plan.canvas": "",
    "Boards/Sketch.excalidraw.md": "",
    "Keep.md": "",
  };
  const errors: unknown[] = [];
  const options = indexerOptions(new MemoryFileSystem(notes), {
    settings: {
      excludedFiles: ["/\\.excalidraw\\.md$/", "**/*.canvas", "/(/"],
    },
  });
  const settings = options.settings();
  const indexer = new VaultIndexer({
    ...options,
    settings: () => settings,
    onError: (_message, error) => errors.push(error),
  });
  await indexer.settled();
  const flagged = () =>
    indexer.index
      .files()
      .filter((file) => file.excluded)
      .map((file) => file.path);
  indexer.applySettings();
  assert.deepEqual(flagged(), ["Boards/Sketch.excalidraw.md"]);
  assert.deepEqual(errors, ["/(/"]);
  // Changing just the origin of the same list must invalidate its matcher.
  settings.excludedFilesAllowGlobs = true;
  indexer.applySettings();
  assert.deepEqual(flagged(), [
    "Boards/Plan.canvas",
    "Boards/Sketch.excalidraw.md",
  ]);
  await indexer.dispose();
});

test("excluded files stay resolvable and are flagged; hidden folders are not indexed", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "[[Old]]",
    "Archive/Old.md": "",
    ".obsidian/workspace.md": "",
    "node_modules/pkg/readme.md": "",
  });
  const options = indexerOptions(fs, {
    settings: { excludedFiles: ["Archive/"] },
  });
  const indexer = new VaultIndexer(options);
  await indexer.settled();
  assert.deepEqual(
    indexer.index.files().map((file) => file.path),
    ["A.md", "Archive/Old.md"],
  );
  assert.equal(indexer.index.file("Archive/Old.md")?.excluded, true);
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), {
    "Archive/Old.md": 1,
  });
  fs.create(".obsidian/new.md", "");
  await indexer.settled();
  assert.equal(indexer.index.file(".obsidian/new.md"), undefined);
  await indexer.dispose();
});

test("a listing over the limit reports a partial index", async () => {
  const fs = new MemoryFileSystem({ "A.md": "", "B.md": "" });
  fs.limit = 1;
  let partial = false;
  const indexer = new VaultIndexer(
    indexerOptions(fs, { onPartial: () => (partial = true) }),
  );
  await indexer.settled();
  assert.equal(partial, true);
  assert.equal(collectNotes(indexer).completeness, "partial");
  assert.equal(indexer.index.files().length, 1);
  await indexer.dispose();
});

test("an unreadable note is reported and does not stop indexing", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
  const errors: string[] = [];
  const options = indexerOptions(fs, {
    parse: async (text) => {
      if (text.includes("[[B]]")) {
        throw new Error("parser crashed");
      }
      return (await import("../../../src/markdown/metadata")).metadata(text);
    },
    onError: (message) => errors.push(message),
  });
  const indexer = new VaultIndexer(options);
  await indexer.settled();
  assert.deepEqual(errors, ["Could not index A.md"]);
  assert.ok(indexer.index.metadata("B.md"));
  await indexer.dispose();
});

test("deleting a folder removes every file in it", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "[[One]] [[Two]]",
    "Topic/One.md": "",
    "Topic/Sub/Two.md": "",
    "Topical.md": "",
  });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  fs.emit({ type: "delete", path: "Topic" });
  await indexer.settled();
  assert.deepEqual(
    indexer.index.files().map((file) => file.path),
    ["A.md", "Topical.md"],
  );
  assert.deepEqual(counts(indexer.index.unresolvedLinks("A.md")), {
    One: 1,
    Two: 1,
  });
  await indexer.dispose();
});

test("saves run one at a time, so two never write the same snapshot file at once", async () => {
  // A slow store (a remote workspace): writes wait until released.
  const store = new MemoryStore();
  const writing = new Set<string>();
  const overlaps: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const slow = {
    read: (name: string) => store.read(name),
    async write(name: string, text: string) {
      if (writing.has(name)) {
        overlaps.push(name);
      }
      writing.add(name);
      await gate;
      await store.write(name, text);
      writing.delete(name);
    },
  };
  const fs = new MemoryFileSystem({ "A.md": "" });
  const indexer = new VaultIndexer(indexerOptions(fs, { store: slow }));
  await indexer.settled();
  await wait();
  fs.create("B.md", "#tag");
  await indexer.settled();
  await wait();
  release();
  await indexer.dispose();
  assert.deepEqual(overlaps, []);
  const snapshot = new Snapshot();
  await snapshot.load(store);
  assert.deepEqual(Object.keys(snapshot.files).sort(), ["A.md", "B.md"]);
});

test("a change to a listed attachment waits for the next save; a new one is saved", async () => {
  const fs = new MemoryFileSystem({ "A.md": "", "out.js": "1" });
  const store = new MemoryStore();
  const indexer = new VaultIndexer(indexerOptions(fs, { store }));
  await indexer.settled();
  await wait();
  const writes = store.writes;
  fs.change("out.js", "rebuilt");
  await wait();
  assert.equal(store.writes, writes);
  assert.equal(indexer.index.file("out.js")?.size, 7);
  fs.create("new.js", "");
  await wait();
  assert.ok(store.writes > writes);
  fs.change("out.js", "rebuilt again");
  await indexer.dispose();
  const snapshot = new Snapshot();
  await snapshot.load(store);
  assert.equal(snapshot.files["out.js"]?.size, 13);
});

test("an edited note waits longer for the save than a new file, which takes it along", async () => {
  const fs = new MemoryFileSystem({ "A.md": "one" });
  const store = new MemoryStore();
  const indexer = new VaultIndexer(
    indexerOptions(fs, {
      store,
      delays: { save: 1, editSave: 60_000, overlay: 1 },
    }),
  );
  await indexer.settled();
  await wait();
  const writes = store.writes;
  fs.change("A.md", "one two");
  await indexer.settled();
  await wait();
  assert.equal(store.writes, writes, "the edit alone is not written yet");
  fs.create("B.md", "");
  await indexer.settled();
  await wait();
  assert.ok(store.writes > writes, "a new file is, at the usual delay");
  const snapshot = new Snapshot();
  await snapshot.load(store);
  assert.equal(snapshot.files["A.md"]?.size, 7);
  await indexer.dispose();
});

test("open-note overlay debounce is near-instant for unresolved link chrome", () => {
  // Gap: index lag after typing a link — was 300 ms; Obsidian is instant-ish.
  assert.equal(OVERLAY_DELAY_MS, 50);
  assert.ok(OVERLAY_DELAY_MS <= 50);
});

test("settled waits for an unsaved edit whose pause has not ended yet", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
  const indexer = new VaultIndexer(
    indexerOptions(fs, { delays: { save: 1, overlay: OVERLAY_DELAY_MS } }),
  );
  await indexer.settled();
  indexer.setOverlay("A.md", () => "[[MissingNote]]");
  await indexer.settled(true);
  assert.deepEqual(counts(indexer.index.unresolvedLinks("A.md")), {
    MissingNote: 1,
  });
  await indexer.dispose();
});

test("a plain settled leaves an unsaved edit in its typing pause alone", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
  const indexer = new VaultIndexer(
    indexerOptions(fs, { delays: { save: 1, overlay: OVERLAY_DELAY_MS } }),
  );
  await indexer.settled();
  indexer.setOverlay("A.md", () => "[[MissingNote]]");
  await indexer.settled();
  assert.deepEqual(counts(indexer.index.unresolvedLinks("A.md")), {});
  await indexer.dispose();
});

test("a real index over notes and attachments is complete once settled", async () => {
  const fs = new MemoryFileSystem({ "A.md": "![[pic.png]]", "pic.png": "" });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  assert.equal(indexer.index.isComplete, true);
  await indexer.dispose();
});

test("an overlay at the default delay re-indexes unresolved links after the pause", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
  const indexer = new VaultIndexer(
    indexerOptions(fs, { delays: { save: 1, overlay: OVERLAY_DELAY_MS } }),
  );
  await indexer.settled();
  indexer.setOverlay("A.md", () => "[[MissingNote]]");
  // Before the debounce fires, disk text still drives the index.
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), { "B.md": 1 });
  assert.deepEqual(counts(indexer.index.unresolvedLinks("A.md")), {});
  await wait(OVERLAY_DELAY_MS + 30);
  await indexer.settled();
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), {});
  assert.deepEqual(counts(indexer.index.unresolvedLinks("A.md")), {
    MissingNote: 1,
  });
  await indexer.dispose();
});

test("a settings change that leaves the index's settings alone re-resolves nothing", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
  const options = indexerOptions(fs);
  const settings = options.settings();
  let current = settings;
  const indexer = new VaultIndexer({ ...options, settings: () => current });
  await indexer.settled();
  let configured = 0;
  const configure = indexer.index.configure.bind(indexer.index);
  indexer.index.configure = (next) => {
    configured++;
    configure(next);
  };
  let resolves = 0;
  indexer.index.onDidResolve(() => resolves++);

  current = { ...settings, rootMarkers: [".vault"] };
  indexer.applySettings();
  indexer.applySettings();
  assert.equal(configured, 0);
  assert.equal(resolves, 0);

  current = { ...settings, excludedFiles: ["B.md"] };
  indexer.applySettings();
  indexer.applySettings();
  assert.equal(configured, 1);
  assert.equal(indexer.index.file("B.md")?.excluded, true);
  // What reads the index learns that it changed without file events.
  assert.equal(resolves, 1);
  await indexer.dispose();
});

test("other files listed before their stats resolve links at once and take their stats later", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "![[pic.png]]",
    "pic.png": "png",
  });
  let release!: () => void;
  fs.statsGate = new Promise((resolve) => (release = resolve));
  const store = new MemoryStore();
  const indexer = new VaultIndexer(indexerOptions(fs, { store }));
  await indexer.ready;
  await wait();
  assert.deepEqual(counts(indexer.index.resolvedLinks("A.md")), {
    "pic.png": 1,
  });
  assert.equal(indexer.index.file("pic.png")?.mtime, 0);
  release();
  await indexer.settled();
  const picture = indexer.index.file("pic.png")!;
  assert.deepEqual(
    [picture.mtime, picture.size],
    [fs.mtimes.get("pic.png"), 3],
  );
  await wait();
  const snapshot = new Snapshot();
  await snapshot.load(store);
  assert.equal(snapshot.files["pic.png"]?.mtime, fs.mtimes.get("pic.png"));
  await indexer.dispose();
});

test("a cached file keeps its stats until the late ones come, and an event meanwhile wins", async () => {
  const fs = new MemoryFileSystem({ "A.md": "", "a.png": "1", "b.png": "2" });
  const store = new MemoryStore();
  const first = new VaultIndexer(indexerOptions(fs, { store }));
  await first.settled();
  await first.dispose();
  await wait();
  const cached = fs.mtimes.get("a.png");

  let release!: () => void;
  fs.statsGate = new Promise((resolve) => (release = resolve));
  const indexer = new VaultIndexer(indexerOptions(fs, { store }));
  await indexer.ready;
  await wait();
  assert.equal(indexer.index.file("a.png")?.mtime, cached);
  // b.png changes after its stat was read: the late stat is older.
  fs.change("b.png", "changed");
  const fresh = fs.mtimes.get("b.png");
  release();
  await indexer.settled();
  assert.equal(indexer.index.file("b.png")?.mtime, fresh);
  assert.equal(indexer.index.file("a.png")?.mtime, cached);
  await indexer.dispose();
});

test("a note's revision rises the moment its unsaved text changes or its editor closes, not when it is parsed", async () => {
  const fs = new MemoryFileSystem({ "A.md": "[[B]]", "B.md": "" });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  const { index } = indexer;
  const first = index.revision("A.md");
  indexer.setOverlay("A.md", () => "[[B]] typed");
  const typed = index.revision("A.md");
  assert.ok(typed > first, "typing is seen before the pause that parses it");
  assert.equal(index.revision("B.md"), index.revision("B.md"));
  await wait();
  await indexer.settled();
  indexer.clearOverlay("A.md");
  assert.ok(index.revision("A.md") > typed, "closing the editor changes it");
  await indexer.dispose();
});

test("a delete in a hidden folder costs no scan of the vault", async () => {
  const fs = new MemoryFileSystem({ "A.md": "" });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  let scans = 0;
  const files = indexer.index.files.bind(indexer.index);
  indexer.index.files = () => {
    scans++;
    return files();
  };
  fs.delete(".git/index.lock");
  assert.equal(scans, 0);
  await indexer.dispose();
});

/** How many link resolutions `change` costs the index. */
function resolutions(index: VaultIndexer["index"], change: () => void) {
  const links = (index as unknown as { links: { resolve: () => unknown } })
    .links;
  const resolve = links.resolve as (...args: unknown[]) => unknown;
  let count = 0;
  (links as { resolve: unknown }).resolve = (...args: unknown[]) => {
    count++;
    return resolve(...args);
  };
  change();
  (links as { resolve: unknown }).resolve = resolve;
  return count;
}

/** A file system whose watch keeps how to deliver a folder's events. */
class FolderMoves extends MemoryFileSystem {
  together!: (deliver: () => void) => void;
  override watch(
    root: string,
    listener: Parameters<MemoryFileSystem["watch"]>[1],
    _limit?: number,
    together?: (deliver: () => void) => void,
  ) {
    this.together = together!;
    return super.watch(root, listener);
  }
}

test("moving or deleting a folder resolves a hub note's links once, not once per file", async () => {
  const names = Array.from({ length: 50 }, (_, at) => `N${at}`);
  const fs = new FolderMoves({
    "Hub.md": names.map((name) => `[[${name}]]`).join(" "),
    ...Object.fromEntries(names.map((name) => [`in/${name}.md`, ""])),
  });
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  const changes: string[] = [];
  indexer.index.onDidChange((change) =>
    changes.push(
      `${change.type} ${indexer.index.backlinks(change.path).length}`,
    ),
  );

  const moved = resolutions(indexer.index, () =>
    fs.together(() => {
      for (const name of names) {
        fs.rename(`in/${name}.md`, `out/${name}.md`);
      }
    }),
  );
  assert.ok(moved <= 50, `${moved}`);
  // Each change is reported once the links are resolved.
  assert.deepEqual(changes, Array(50).fill("rename 1"));

  const deleted = resolutions(indexer.index, () =>
    fs.emit({ type: "delete", path: "out" }),
  );
  assert.ok(deleted <= 50, `${deleted}`);
  assert.equal(indexer.index.unresolvedLinks("Hub.md").size, 50);
  await indexer.dispose();
});
