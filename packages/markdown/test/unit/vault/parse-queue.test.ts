import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { metadata } from "../../../src/markdown/metadata";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import { ParseQueue } from "../../../src/plugins/vault/parse-queue";
import { Snapshot } from "../../../src/plugins/vault/snapshot";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

test("unsaved text is indexed but its metadata is not kept in the snapshot", async () => {
  const index = new MemoryVaultIndex({
    root: "memory:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.addFiles([
    { uri: "memory:///vault/A.md", path: "A.md", mtime: 1, size: 5 },
    { uri: "memory:///vault/B.md", path: "B.md", mtime: 1, size: 0 },
  ]);
  const snapshot = new Snapshot();
  let parses = 0;
  const queue = new ParseQueue({
    index,
    snapshot,
    fs: { read: async () => new TextEncoder().encode("[[B]]") },
    parse: async (text) => {
      parses++;
      return metadata(text);
    },
    hash,
    onSnapshotChanged: () => {},
    onDrained: () => {},
    onError: assert.fail,
  });
  queue.enqueue("A.md");
  await queue.drained();
  assert.deepEqual(Object.keys(snapshot.metadata), [hash("[[B]]")]);
  await snapshot.save({ read: async () => undefined, write: async () => {} });

  // Typing: each pause indexes the note's unsaved text.
  for (const text of ["[[B]] a", "[[B]] ab", "[[B]] abc"]) {
    queue.setOverlay("A.md", text);
    await queue.drained();
  }
  assert.equal(index.metadata("A.md")?.links.length, 1);
  assert.deepEqual(
    Object.keys(snapshot.metadata),
    [hash("[[B]]")],
    "no typing state stays in memory",
  );
  assert.equal(snapshot.isDirty, false, "nor makes a shard to write");

  // Unsaved text equal to what is known reuses it.
  const before = parses;
  queue.setOverlay("A.md", "[[B]]");
  await queue.drained();
  assert.equal(parses, before);
});

test("only a parse of unsaved text gives the index the text, to tell a header that did not change", async () => {
  const index = new MemoryVaultIndex({
    root: "memory:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.addFiles([
    { uri: "memory:///vault/A.md", path: "A.md", mtime: 1, size: 5 },
  ]);
  const texts: (string | undefined)[] = [];
  const set = index.setMetadata.bind(index);
  index.setMetadata = (path, note, text) => {
    texts.push(text);
    set(path, note, text);
  };
  const queue = new ParseQueue({
    index,
    snapshot: new Snapshot(),
    fs: { read: async () => new TextEncoder().encode("---\ntitle: A\n---\nx") },
    parse: async (text) => metadata(text),
    hash,
    onSnapshotChanged: () => {},
    onDrained: () => {},
    onError: assert.fail,
  });
  queue.enqueue("A.md");
  await queue.drained();
  queue.setOverlay("A.md", "---\ntitle: A\n---\nx and typing");
  await queue.drained();
  queue.clearOverlay("A.md");
  await queue.drained();
  assert.deepEqual(texts, [
    undefined,
    "---\ntitle: A\n---\nx and typing",
    undefined,
  ]);
});

test("a note that fails to parse leaves the index incomplete until a parse of it succeeds", async () => {
  const index = new MemoryVaultIndex({
    root: "memory:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.addFiles([
    { uri: "memory:///vault/A.md", path: "A.md", mtime: 1, size: 5 },
  ]);
  let fail = true;
  const errors: string[] = [];
  const queue = new ParseQueue({
    index,
    snapshot: new Snapshot(),
    fs: { read: async () => new TextEncoder().encode("[[B]]") },
    parse: async (text) => {
      if (fail) {
        throw new Error("parser crashed");
      }
      return metadata(text);
    },
    hash,
    onSnapshotChanged: () => {},
    onDrained: () => {},
    onError: (path) => errors.push(path),
  });
  queue.enqueue("A.md");
  await queue.drained();
  assert.deepEqual(errors, ["A.md"]);
  assert.equal(index.isComplete, false, "its links are unknown");

  fail = false;
  queue.enqueue("A.md");
  await queue.drained();
  assert.equal(index.isComplete, true);
});
