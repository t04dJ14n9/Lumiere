import test from "node:test";
import assert from "node:assert/strict";
import { VaultIndexer } from "../../../src/plugins/vault/indexer";
import { indexerOptions, MemoryFileSystem, MemoryStore } from "./memory-fs";

const times = (indexer: VaultIndexer) =>
  indexer.index.files().map((file) => [file.path, file.ctime, file.mtime]);

test("the index knows when a file was created, and takes the modified time where the file system gives none", async () => {
  const fs = new MemoryFileSystem({
    "A.md": "a",
    "img.png": "x",
    "b.pdf": "y",
  });
  fs.ctimes.set("A.md", 100);
  fs.ctimes.set("img.png", 200);
  // A file system without creation times says 0.
  fs.ctimes.set("b.pdf", 0);
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.settled();
  assert.deepEqual(times(indexer), [
    ["A.md", 100, 1],
    ["b.pdf", 3, 3],
    ["img.png", 200, 2],
  ]);
  await indexer.dispose();
});

test("the created time comes back from the saved snapshot before any listing", async () => {
  const fs = new MemoryFileSystem({ "A.md": "a", "img.png": "x" });
  fs.ctimes.set("A.md", 100);
  fs.ctimes.set("img.png", 200);
  const store = new MemoryStore();
  const first = new VaultIndexer(indexerOptions(fs, { store }));
  await first.settled();
  await first.dispose();

  fs.gate = new Promise(() => {});
  const second = new VaultIndexer(indexerOptions(fs, { store }));
  await second.ready;
  assert.deepEqual(times(second), [
    ["A.md", 100, 1],
    ["img.png", 200, 2],
  ]);
});

test("files statted after the listing are announced, with their times", async () => {
  const fs = new MemoryFileSystem({ "A.md": "a", "img.png": "xy" });
  fs.ctimes.set("img.png", 200);
  let release!: () => void;
  fs.statsGate = new Promise<void>((resolve) => (release = resolve));
  const indexer = new VaultIndexer(indexerOptions(fs));
  await indexer.fileListReady;
  await new Promise((resolve) => setTimeout(resolve, 20));
  let announced: number | undefined;
  indexer.index.onDidResolve(() => {
    announced = indexer.index.file("img.png")?.ctime;
  });
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(indexer.index.file("img.png")?.size, 2);
  assert.equal(announced, 200);
  await indexer.dispose();
});
