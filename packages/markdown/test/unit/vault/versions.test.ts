import test from "node:test";
import assert from "node:assert/strict";
import { metadata } from "../../../src/markdown/metadata";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import type { NoteMetadata } from "../../../src/markdown/metadata";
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

test("a note's revision rises for every event on it, even with the same time and size, and for nothing else", () => {
  const index = vault({ "A.md": "text", "B.md": "" });
  const revision = (path: string) => index.revision(path);
  const a = revision("A.md");
  const b = revision("B.md");
  index.setMetadata("A.md", metadata("typing, parsed"));
  assert.equal(revision("A.md"), a, "a parse does not change the text");
  index.upsertFile(entry("A.md"));
  const sameStats = revision("A.md");
  assert.ok(sameStats > a, "a file event with the same stats may be new text");
  index.upsertFile(entry("A.md", 2));
  assert.ok(revision("A.md") > sameStats);
  assert.equal(revision("B.md"), b, "other notes are untouched");
  index.touch("B.md");
  assert.ok(revision("B.md") > b);

  const before = revision("A.md");
  index.deleteFile("A.md");
  index.upsertFile(entry("A.md"));
  assert.ok(revision("A.md") > before, "a new file at the same path is new");
  index.renameFile("A.md", entry("C.md"));
  assert.ok(revision("C.md") > 0);
  assert.equal(revision("Nope.md"), 0, "no such note");
});

/** A large header: reading its values twice for each update is what this avoids. */
const BIG_HEADER = `---\n${Array.from({ length: 4000 }, (_, i) => `key${i}: value ${i}`).join("\n")}\n---\n`;

/** `note` with a frontmatter that fails when anything reads its values. */
function unreadable(note: NoteMetadata): NoteMetadata {
  const refuse = () => {
    throw new Error("the frontmatter values were read");
  };
  const values = new Proxy(note.frontmatter ?? {}, {
    get: refuse,
    ownKeys: refuse,
    getOwnPropertyDescriptor: refuse,
    has: refuse,
  });
  return { ...note, frontmatter: values };
}

test("typing below a large header does not read its values, and the counter still follows the header", () => {
  const index = vault({ "A.md": `${BIG_HEADER}body` });
  /** The note as the parse queue gives it to the index: unsaved text, parsed. */
  const typed = (text: string, guarded = false) =>
    index.setMetadata(
      "A.md",
      guarded ? unreadable(metadata(text)) : metadata(text),
      text,
    );
  // The first pause after the note opened has no header to go by.
  typed(`${BIG_HEADER}body`);
  assert.deepEqual(
    risen(index, () => typed(`${BIG_HEADER}body, and words typed`, true)),
    [],
    "the same header: nothing moved, nothing read",
  );
  assert.deepEqual(
    risen(index, () => typed(`${BIG_HEADER}more`, true)),
    [],
  );
  const edited = BIG_HEADER.replace("key7: value 7", "key7: value seven");
  assert.deepEqual(
    risen(index, () => typed(`${edited}more`)),
    ["properties"],
    "a value in the header changed",
  );
  assert.deepEqual(
    risen(index, () => typed(`${edited}and more`, true)),
    [],
    "the edited header is the one to go by now",
  );
  assert.deepEqual(
    risen(index, () => typed("no header")),
    ["properties"],
    "the header went",
  );
});

test("a header whose closing line can still grow is compared by its values", () => {
  const index = vault({ "A.md": "---\ntitle: A\n---" });
  const typed = (text: string) =>
    index.setMetadata("A.md", metadata(text), text);
  typed("---\ntitle: A\n---");
  // `---x` is not a closing line: the note has no header any more.
  assert.deepEqual(
    risen(index, () => typed("---\ntitle: A\n---x")),
    ["properties"],
  );
  typed("---\r\ntitle: A\r\n---\r\nbody");
  assert.deepEqual(
    risen(index, () => typed("---\r\ntitle: A\r\n---\r\nbody, typed")),
    [],
    "a header closed by a line break is the same while it is a prefix",
  );
});

test("an update from the file forgets the header, so the next one compares values", () => {
  const index = vault({ "A.md": "---\ntitle: A\n---\nbody" });
  const typed = (text: string) =>
    index.setMetadata("A.md", metadata(text), text);
  typed("---\ntitle: A\n---\nbody");
  // As when the note is saved, or its editor closes: parsed from the file.
  index.setMetadata("A.md", metadata("---\ntitle: B\n---\nbody"));
  // The header the index held before is not the one of the metadata it holds.
  assert.deepEqual(
    risen(index, () => typed("---\ntitle: A\n---\nbody, typed")),
    ["properties"],
  );
});
