import test from "node:test";
import assert from "node:assert/strict";
import {
  exclusionMatcher,
  isIgnoredPath,
} from "../../../src/plugins/vault/exclusion";
import { findVaultRoot, foldersUpTo } from "../../../src/plugins/vault/roots";
import { Snapshot } from "../../../src/plugins/vault/snapshot";
import { MemoryStore } from "./memory-fs";

test("the vault root is the nearest folder with a marker, else the workspace folder", async () => {
  const folders = foldersUpTo(
    "file:///ws/vault/notes/deep/Note.md",
    "file:///ws/",
  );
  assert.deepEqual(folders, [
    "file:///ws/vault/notes/deep",
    "file:///ws/vault/notes",
    "file:///ws/vault",
    "file:///ws",
  ]);
  const markers = new Set(["file:///ws/vault", "file:///ws"]);
  assert.equal(
    await findVaultRoot(folders, async (folder) => markers.has(folder)),
    "file:///ws/vault",
  );
  assert.equal(await findVaultRoot(folders, async () => false), "file:///ws");
  assert.deepEqual(foldersUpTo("file:///ws/Note.md", "file:///ws"), [
    "file:///ws",
  ]);
});

/**
 * Obsidian 1.15.1 (code read of its MetadataCache.updateUserIgnoreFilters):
 * an entry is trimmed; `/…/` longer than two characters is a regular
 * expression with only the `i` flag, tested unanchored against the vault
 * path; any other entry is a case-insensitive raw prefix of that path. An
 * invalid regular expression is skipped. `*`, `?` and `{` are ordinary
 * characters.
 */
test("excluded-file filters match as Obsidian's Excluded files do", () => {
  const cases: [string[], string, boolean][] = [
    // A plain entry is a raw, case-insensitive prefix: no folder boundary.
    [["Archive/"], "Archive/Old.md", true],
    [["Archive/"], "archive/old.md", true],
    [["Archive/"], "Archive.md", false],
    [["Archive/"], "notes/Archive/Old.md", false],
    [["Daily"], "Daily.md", true],
    [["Daily"], "Daily/2026-10-08.md", true],
    [["Daily"], "Dailyish.md", true],
    [["daily"], "Daily/2026-10-08.md", true],
    [["  Archive/  "], "Archive/Old.md", true],
    // A leading slash is part of a plain entry, and no path starts with one.
    [["/Archive"], "Archive/Old.md", false],
    // `/…/` is a regular expression, unanchored, case-insensitive.
    [["/Templates/"], "Templates/Meeting.md", true],
    [["/Templates/"], "notes/Templates/Meeting.md", true],
    [["/Templates/"], "MyTemplates.md", true],
    [["/templates/"], "Templates/Meeting.md", true],
    [["/^Archive\\/.*/"], "Archive/a.md", true],
    [["/^Archive\\/.*/"], "archive/a.md", true],
    [["/^Archive\\/.*/"], "notes/Archive/a.md", false],
    [["/\\.excalidraw\\.md$/"], "Drawing.excalidraw.md", true],
    [["/\\.excalidraw\\.md$/"], "a/b/Drawing.excalidraw.md", true],
    [["/\\.excalidraw\\.md$/"], "Drawing.md", false],
    [["/daily-.*/"], "notes/Daily-1.md", true],
    // One or two characters are not a regular expression.
    [["/"], "/x.md", true],
    [["//"], "//x.md", true],
    [["//"], "x.md", false],
    // Wildcards mean nothing in a plain entry.
    [["*.pdf"], "paper.pdf", false],
    [["**/*.excalidraw.md"], "Drawing.excalidraw.md", false],
    [["note?.md"], "note1.md", false],
    [["{Inbox,Scratch}/**"], "Scratch/idea.md", false],
    [["a+b (1).md"], "a+b (1).md", true],
    [["a.b"], "axb", false],
    // Empty entries match nothing.
    [[" ", ""], "A.md", false],
  ];
  for (const [filters, path, expected] of cases) {
    assert.equal(
      exclusionMatcher(filters)(path),
      expected,
      `${filters} ${path}`,
    );
  }
});

test("an invalid regular expression is skipped, reported once, and the other filters still apply", () => {
  const invalid: string[] = [];
  const excludes = exclusionMatcher(["/(/", "Archive/", "/[/"], {
    onInvalid: (filter) => invalid.push(filter),
  });
  assert.equal(excludes("Archive/Old.md"), true);
  assert.equal(excludes("Other.md"), false);
  assert.deepEqual(invalid, ["/(/", "/[/"]);
  assert.doesNotThrow(() => exclusionMatcher(["/(/"])("A.md"));
});

test("an explicit VS Code setting keeps VSCodian's globs; regular expressions and plain entries are Obsidian's", () => {
  const cases: [string[], string, boolean][] = [
    [["**/*.excalidraw.md"], "a/b/Drawing.excalidraw.md", true],
    [["**/*.excalidraw.md"], "Drawing.excalidraw.md", true],
    [["*.pdf"], "paper.pdf", true],
    [["*.pdf"], "papers/paper.pdf", false],
    [["{Inbox,Scratch}/**"], "Scratch/idea.md", true],
    [["note?.md"], "note1.md", true],
    [["note?.md"], "note10.md", false],
    [["/^Archive\\/.*/"], "Archive/a.md", true],
    [["Daily"], "Dailyish.md", true],
    [["archive/"], "Archive/a.md", true],
  ];
  for (const [filters, path, expected] of cases) {
    assert.equal(
      exclusionMatcher(filters, { globs: true })(path),
      expected,
      `${filters} ${path}`,
    );
  }
});

test("hidden folders and node_modules are never indexed", () => {
  assert.equal(isIgnoredPath(".obsidian/app.json"), true);
  assert.equal(isIgnoredPath("notes/.trash/Old.md"), true);
  assert.equal(isIgnoredPath("node_modules/x/README.md"), true);
  assert.equal(isIgnoredPath("notes/Note.md"), false);
});

test("snapshots round-trip in shards, rewrite only what changed and drop orphans", async () => {
  const store = new MemoryStore();
  const snapshot = new Snapshot();
  snapshot.setFile("A.md", {
    uri: "file:///A.md",
    mtime: 1,
    size: 2,
    hash: "a1",
  });
  snapshot.setMetadata("a1", { links: [] } as never);
  snapshot.setMetadata("b2", { links: [] } as never);
  await snapshot.save(store);
  assert.deepEqual([...store.files.keys()].sort(), [
    "files",
    "metadata-33",
    "metadata-50",
  ]);
  const restored = new Snapshot();
  await restored.load(store);
  assert.deepEqual(Object.keys(restored.metadata), ["a1"], "orphan b2 dropped");
  assert.deepEqual(restored.files["A.md"], snapshot.files["A.md"]);

  const writes = store.writes;
  restored.setMetadata("c3", { links: [] } as never);
  await restored.save(store);
  assert.equal(store.writes, writes + 1, "only one shard is written");
  assert.equal(restored.isDirty, false);
});

test("snapshots from another version or unreadable files start empty", async () => {
  const store = new MemoryStore();
  store.files.set(
    "files",
    JSON.stringify({ version: 0, files: { "A.md": {} } }),
  );
  const old = new Snapshot();
  await old.load(store);
  assert.deepEqual(Object.keys(old.files), []);
  store.files.set("files", "not json");
  await old.load(store);
  assert.deepEqual(Object.keys(old.files), []);
});

test("snapshots keep Maps in metadata, such as footnote references", async () => {
  const { metadata } = await import("../../../src/markdown/metadata");
  const note = metadata("Text[^1]\n\n[^1]: Note");
  assert.equal(note.footnotes.references.size, 1);
  const store = new MemoryStore();
  const snapshot = new Snapshot();
  snapshot.setFile("A.md", {
    uri: "file:///A.md",
    mtime: 1,
    size: 1,
    hash: "0h",
  });
  snapshot.setMetadata("0h", note);
  await snapshot.save(store);
  const restored = new Snapshot();
  await restored.load(store);
  const references = restored.metadata["0h"]!.footnotes.references;
  assert.ok(references instanceof Map);
  assert.deepEqual(
    [...references.keys()],
    [...note.footnotes.references.keys()],
  );
});

test("packing positions round-trips real metadata exactly", async () => {
  const { metadata } = await import("../../../src/markdown/metadata");
  const { pack, unpack } = await import("../../../src/plugins/vault/snapshot");
  const note = metadata(
    '---\ntags: [a]\nup: "[[Home]]"\n---\n# Title\n\nText [[Link#Part|x]] #tag ^block\n\n- [ ] task[^1]\n\n[^1]: note',
  );
  const restored = unpack(JSON.parse(JSON.stringify(pack(note))));
  assert.deepEqual(restored, note);
  assert.ok(
    JSON.stringify(pack(note)).length < JSON.stringify(note).length * 0.7,
  );
});

test("unpacking never lets a stored key set a prototype", async () => {
  const { unpack } = await import("../../../src/plugins/vault/snapshot");
  const stored = JSON.parse(
    '{"frontmatter":{"__proto__":{"polluted":true}},"blocks":{"__proto__":{"id":"x"}}}',
  );
  const restored = unpack(stored) as Record<string, Record<string, unknown>>;
  assert.equal(Object.getPrototypeOf(restored.frontmatter), Object.prototype);
  assert.equal(Object.getPrototypeOf(restored.blocks), null);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.deepEqual(Object.keys(restored.frontmatter!), ["__proto__"]);
});

test("nested vaults get separate property scopes within one opened workspace", async () => {
  // Ported from the source's property-editing tests: the property type scope
  // is now the vault root (DESIGN §12.1), found from root markers.
  const roots = new Set([
    "file:///workspace/PersonalVault",
    "file:///workspace/DServerWiki",
  ]);
  const visited: string[] = [];
  const isVault = async (folder: string) => {
    visited.push(folder);
    return roots.has(folder);
  };
  const rootOf = (note: string) =>
    findVaultRoot(foldersUpTo(note, "file:///workspace"), isVault);
  assert.equal(
    await rootOf("file:///workspace/PersonalVault/wiki/one.md"),
    "file:///workspace/PersonalVault",
  );
  assert.equal(
    await rootOf("file:///workspace/DServerWiki/wiki/two.md"),
    "file:///workspace/DServerWiki",
  );
  assert.equal(
    await rootOf("file:///workspace/docs/three.md"),
    "file:///workspace",
  );
  assert.equal(
    visited.some((folder) => !folder.startsWith("file:///workspace")),
    false,
  );
});
