import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import type { IndexVersions } from "../../../src/plugins/vault/api";

function entry(path: string, mtime = 1, excluded = false) {
  return { uri: `file:///vault/${path}`, path, mtime, size: 1, excluded };
}

function vault(notes: Record<string, string>) {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles(Object.keys(notes).map((path) => entry(path)));
  for (const [path, text] of Object.entries(notes)) {
    index.setMetadata(path, metadata(text));
  }
  return index;
}

/** The names of the counters that rose while `change` ran. */
function risen(index: MemoryVaultIndex, change: () => void): string[] {
  const before = { ...index.versions };
  change();
  return (Object.keys(before) as (keyof IndexVersions)[]).filter(
    (name) => index.versions[name] !== before[name],
  );
}

test("typing that leaves links, tags, aliases and properties as they were raises no counter", () => {
  const index = vault({
    "A.md": "---\ntitle: A\ntags: [x]\naliases: [Alpha]\n---\n[[B]] #inline\n",
    "B.md": "",
  });
  const moved = risen(index, () =>
    index.setMetadata(
      "A.md",
      metadata(
        "---\ntitle: A\ntags: [x]\naliases: [Alpha]\n---\nmore words first [[B]] #inline\n",
      ),
    ),
  );
  assert.deepEqual(moved, []);
});

test("adding and removing a file raises files and paths; a new time raises only files", () => {
  const index = vault({ "A.md": "" });
  assert.deepEqual(
    risen(index, () => index.upsertFile(entry("B.md"))),
    ["files", "paths"],
  );
  assert.deepEqual(
    risen(index, () => index.upsertFile(entry("B.md", 2))),
    ["files"],
  );
  assert.deepEqual(
    risen(index, () => index.upsertFile(entry("B.md", 2))),
    [],
  );
  assert.deepEqual(
    risen(index, () => index.upsertFile(entry("B.md", 2, true))),
    ["files", "paths"],
  );
  assert.deepEqual(
    risen(index, () => index.deleteFile("B.md")),
    ["files", "paths"],
  );
});

test("a link, an alias, a tag or a property that changes raises its own counter", () => {
  const index = vault({ "A.md": "text", "B.md": "" });
  const edit = (text: string) =>
    risen(index, () => index.setMetadata("A.md", metadata(text)));
  assert.deepEqual(edit("[[B]]"), ["links"]);
  assert.deepEqual(edit("[[B]] [[B]]"), ["links"]);
  assert.deepEqual(edit("[[B]] [[B]] #tag"), ["tags"]);
  assert.deepEqual(edit("---\naliases: [Alpha]\n---\n[[B]] [[B]] #tag"), [
    "aliases",
    "properties",
  ]);
  assert.deepEqual(
    edit("---\naliases: [Alpha]\ntitle: T\n---\n[[B]] [[B]] #tag"),
    ["properties"],
  );
});

test("a note gaining its metadata raises properties, and losing it the counters of what it held", () => {
  const index = new MemoryVaultIndex({
    root: "file:///vault",
    folderNote: "",
    linkFormat: "shortest",
  });
  index.replaceFiles([entry("A.md")]);
  assert.deepEqual(
    risen(index, () => index.setMetadata("A.md", metadata("[[Gone]] #t"))),
    ["links", "tags", "properties"],
  );
  assert.deepEqual(
    risen(index, () => index.setMetadata("A.md", undefined)),
    ["links", "tags", "properties"],
  );
});

test("a file that makes an unresolved link resolve raises links, and a rename raises paths", () => {
  const index = vault({ "A.md": "[[B]]" });
  assert.deepEqual(
    risen(index, () => index.upsertFile(entry("B.md"))),
    ["files", "paths", "links"],
  );
  assert.ok(
    risen(index, () => index.renameFile("B.md", entry("C.md"))).includes(
      "paths",
    ),
  );
});

test("link settings raise links even when every link resolves as before", () => {
  const index = vault({ "A.md": "[[B]]", "B.md": "" });
  assert.deepEqual(
    risen(index, () =>
      index.configure({ folderNote: "_index.md", linkFormat: "shortest" }),
    ),
    ["links"],
  );
});

test("backlinks from the inverted index equal inverting resolvedLinks, through a run of changes", () => {
  const index = vault({
    "A.md": "[[B]] [[B]] [[A]] [[C]]",
    "B.md": "[[A]] [[dir/D]]",
    "C.md": "",
    "dir/D.md": "[[B]]",
  });
  const invert = () => {
    const expected = new Map<string, { path: string; count: number }[]>();
    for (const source of index.files().map((file) => file.path)) {
      for (const [target, count] of index.resolvedLinks(source)) {
        if (target !== source) {
          expected.set(target, [
            ...(expected.get(target) ?? []),
            { path: source, count },
          ]);
        }
      }
    }
    return expected;
  };
  const check = () => {
    const expected = invert();
    for (const file of index.files()) {
      const sorted = (expected.get(file.path) ?? []).sort((a, b) =>
        a.path < b.path ? -1 : 1,
      );
      assert.deepEqual(index.backlinks(file.path), sorted, file.path);
    }
  };
  check();
  index.setMetadata("C.md", metadata("[[B]] [[A]]"));
  check();
  index.upsertFile(entry("E.md"));
  index.setMetadata("E.md", metadata("[[B]] [[dir/D]] [[Missing]]"));
  check();
  index.renameFile("B.md", entry("moved/B.md"));
  check();
  index.deleteFile("A.md");
  check();
  index.setMetadata("dir/D.md", undefined);
  check();
  index.configure({ folderNote: "", linkFormat: "absolute" });
  check();
  index.removeFilesExcept(new Set(["E.md", "C.md"]));
  check();
});
