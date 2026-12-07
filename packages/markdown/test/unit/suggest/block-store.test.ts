import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { blockStoreOf } from "../../../src/plugins/suggest/block-store";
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

test("a provider that cannot read notes offers what it did before, whatever a panel read", async () => {
  const index = vault();
  const alone = new SuggestionIndex(vault());
  const native = new SuggestionIndex(index);
  const before = native.query("Home.md", request).map((item) => item.label);
  const reader = panel(index);
  await reader.suggestions.prepare("Home.md", request);
  assert.ok(found(reader).length > before.length);
  // The text editor's provider has no reader: a paragraph with no id would
  // insert an id that no one writes into the note.
  assert.deepEqual(
    native.query("Home.md", request).map((item) => item.label),
    before,
  );
  assert.deepEqual(
    native.query("Home.md", request).map((item) => item.label),
    alone.query("Home.md", request).map((item) => item.label),
  );
});

test("every note of a large vault keeps its blocks, and attachments take no room from notes", async () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  const count = 20_050;
  const entry = (path: string) => ({
    path,
    uri: `file:///vault/${path}`,
    size: 1,
    mtime: 1,
    excluded: false,
  });
  // Attachments sort before the notes, and there are more than any cap.
  index.addFiles([
    ...Array.from({ length: count }, (_, i) => entry(`a-${i}.png`)),
    ...Array.from({ length: count }, (_, i) => entry(`n-${i}.md`)),
  ]);
  for (let i = 0; i < count; i++) {
    index.setMetadata(`n-${i}.md`, metadata(`Paragraph ${i}\n`));
  }
  const reads: string[] = [];
  const suggestions = new SuggestionIndex(index, async (file) => {
    reads.push(file.path);
    return `Paragraph ${file.path.slice(2, -3)}\n`;
  });
  const last = { kind: "block" as const, query: `Paragraph ${count - 1}` };
  await suggestions.prepare("n-0.md", last);
  assert.equal(reads.length, count, "only notes are read, each of them");
  assert.deepEqual(
    suggestions.query("n-0.md", last).map((item) => item.label),
    [`Paragraph ${count - 1}`],
  );
});

test("blocks of notes that left the vault are dropped when the vault is read again", async () => {
  const index = vault();
  const first = panel(index);
  await first.suggestions.prepare("Home.md", request);
  const store = blockStoreOf(index);
  assert.equal(store.size, 3);
  // No panel is told: the notes go while none is looking.
  index.deleteFile("Other.md");
  index.deleteFile("Blocks.md");
  const second = panel(index);
  await second.suggestions.prepare("Home.md", request);
  assert.equal(store.size, 1);
  assert.deepEqual(found(second), []);
});
