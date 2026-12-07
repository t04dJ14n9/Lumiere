import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { BlockStore } from "../../../src/plugins/suggest/block-store";
import { SuggestionIndex } from "../../../src/plugins/suggest/sources";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

const TEXTS: Record<string, string> = {
  "Blocks.md": "First paragraph here.\n\nSecond one ^two\n\nThird.\n",
  "Other.md": "Another first thing.\n\nAnd more.\n",
  "Home.md": "I am typing [[^^first here.\n",
};

function vault() {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  for (const [path, text] of Object.entries(TEXTS)) {
    index.upsertFile({
      path,
      uri: `file:///vault/${path}`,
      size: text.length,
      mtime: 1,
      excluded: false,
    });
    index.setMetadata(path, metadata(text));
  }
  return index;
}

const request = {
  kind: "block" as const,
  query: "first",
  caret: TEXTS["Home.md"]!.indexOf(" here"),
};

/** A panel's index over the vault, counting the notes it reads. */
function panel(index: MemoryVaultIndex) {
  const reads: string[] = [];
  const suggestions = new SuggestionIndex(index, async (file) => {
    reads.push(file.path);
    return TEXTS[file.path]!;
  });
  return { reads, suggestions };
}

type Panel = ReturnType<typeof panel>;

const found = (shown: Panel) =>
  shown.suggestions
    .query("Home.md", request)
    .map((item) => [item.label, item.detail]);

test("panels on one vault share the blocks they read, and offer the same as each would alone", async () => {
  const index = vault();
  const first = panel(index);
  await first.suggestions.prepare("Home.md", request);
  assert.deepEqual(first.reads.sort(), ["Blocks.md", "Home.md", "Other.md"]);

  // A second panel, opened later, reads nothing and offers the same blocks.
  const second = panel(index);
  await second.suggestions.prepare("Home.md", request);
  assert.deepEqual(second.reads, []);
  assert.deepEqual(found(second), found(first));

  const alone = panel(vault());
  await alone.suggestions.prepare("Home.md", request);
  assert.deepEqual(found(second), found(alone));
  assert.ok(found(alone).length >= 2);
});

test("a panel that asked before another read the blocks offers them on its next query", async () => {
  const index = vault();
  const early = panel(index);
  // Nothing read yet: only blocks with an id, and here none match.
  assert.deepEqual(found(early), []);
  const reader = panel(index);
  await reader.suggestions.prepare("Home.md", request);
  assert.deepEqual(found(early), found(reader));
  assert.ok(found(early).length >= 2);
});

test("a note whose text changed is read again by every panel", async () => {
  const index = vault();
  const one = panel(index);
  const two = panel(index);
  await one.suggestions.prepare("Home.md", request);
  await two.suggestions.prepare("Home.md", request);
  assert.deepEqual(two.reads, []);
  TEXTS["Other.md"] = "Another first thing, edited.\n";
  try {
    index.setMetadata("Other.md", metadata(TEXTS["Other.md"]));
    await two.suggestions.prepare("Home.md", request);
    assert.deepEqual(two.reads, ["Other.md"]);
    assert.ok(
      found(two).some(([label]) => label === "Another first thing, edited."),
    );
    // The first panel sees the shared entry, not its own stale copy.
    await one.suggestions.prepare("Home.md", request);
    assert.deepEqual(one.reads.length, 3);
    assert.deepEqual(found(one), found(two));
  } finally {
    TEXTS["Other.md"] = "Another first thing.\n\nAnd more.\n";
  }
});

test("a store keeps at most its limit of notes, and still replaces the ones it has", () => {
  const index = vault();
  const files = index.files();
  const store = new BlockStore(2);
  assert.deepEqual(
    store.withRoom(files).map((file) => file.path),
    ["Blocks.md", "Home.md"],
  );
  for (const file of files.slice(0, 2)) {
    store.set(file, index.metadata(file.path)!, []);
  }
  // Full: nothing new is read, but a note that changed is read to replace its entry.
  assert.deepEqual(
    store.withRoom(files).map((file) => file.path),
    ["Blocks.md", "Home.md"],
  );
  const [blocks, home] = files;
  assert.ok(store.get(blocks!, index.metadata(blocks!.path)));
  index.setMetadata(home!.path, metadata(`${TEXTS[home!.path]!}more`));
  assert.equal(store.get(home!, index.metadata(home!.path)), undefined);
  store.delete(blocks!.path);
  assert.deepEqual(
    store.withRoom(files).map((file) => file.path),
    ["Blocks.md", "Home.md"].sort(),
  );
});
