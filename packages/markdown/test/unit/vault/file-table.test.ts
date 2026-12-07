import test from "node:test";
import assert from "node:assert/strict";
import { FileTable, vaultFile } from "../../../src/plugins/vault/file-table";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";

const entry = (path: string) => ({
  uri: `file:///vault/${path}`,
  path,
  mtime: 1,
  size: 1,
});

// Two files whose paths differ only in case (a case-sensitive disk) share one
// case-insensitive lookup slot; deleting the one that holds it must hand the
// slot to the other, or the survivor cannot be found without its exact case.
test("deleting one of two case-variant files leaves the other findable in any case", () => {
  for (const order of [
    ["Note.md", "note.md"],
    ["note.md", "Note.md"],
  ]) {
    for (const removed of order) {
      const table = new FileTable();
      for (const path of order) {
        table.set(vaultFile(entry(path)));
      }
      const kept = order.find((path) => path !== removed)!;
      assert.equal(table.delete(removed)?.path, removed);
      assert.equal(table.size, 1);
      assert.equal(table.countOfKind("x.md"), 1);
      assert.equal(table.find("NOTE.md")?.path, kept, `${order} - ${removed}`);
      assert.equal(table.find(kept)?.path, kept);
      assert.equal(table.find(removed)?.path, kept);
      assert.deepEqual(
        table.withKey("note").map((file) => file.path),
        [kept],
      );
    }
  }
});

test("deleting the last case variant removes its lookup slot and its folder", () => {
  const table = new FileTable();
  table.set(vaultFile(entry("Dir/Note.md")));
  table.set(vaultFile(entry("dir/note.md")));
  table.delete("dir/note.md");
  assert.equal(table.hasFolder("DIR"), true);
  table.delete("Dir/Note.md");
  assert.equal(table.find("DIR/NOTE.md"), undefined);
  assert.equal(table.hasFolder("dir"), false);
  assert.equal(table.size, 0);
});

test("a rooted link still finds the surviving case variant after the other is deleted", () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(
    ["Home.md", "Dir/Note.md", "dir/note.md"].map((path) => entry(path)),
  );
  index.deleteFile("dir/note.md");
  assert.equal(index.resolveLink("/DIR/NOTE", "Home.md")?.path, "Dir/Note.md");
});
