import assert from "node:assert/strict";
import test from "node:test";
import { unlinkedAttachments } from "../../../src/plugins/attachments/unlinked";
import { memoryVaults } from "../views/fakes";

function vault() {
  return memoryVaults({
    "A.md": "![[only-a.png]] ![[shared.png]] [[B]] [A](docs/spec.pdf)",
    "B.md": "![[shared.png]]",
    "C.md": "![[only-c.png]] ![[A]] [[board.canvas]]",
    "only-a.png": "",
    "only-c.png": "",
    "shared.png": "",
    "docs/spec.pdf": "",
    "board.canvas": "",
  }).index;
}

const paths = (files: readonly { path: string }[]) =>
  files.map((file) => file.path).sort();

test("only attachments no other note links to are offered", () => {
  assert.deepEqual(paths(unlinkedAttachments(vault(), ["A.md"])), [
    "docs/spec.pdf",
    "only-a.png",
  ]);
});

test("deleting several notes together frees what they alone shared", () => {
  assert.deepEqual(paths(unlinkedAttachments(vault(), ["A.md", "B.md"])), [
    "docs/spec.pdf",
    "only-a.png",
    "shared.png",
  ]);
});

test("notes, canvases and bases are never offered, only attachments", () => {
  assert.deepEqual(paths(unlinkedAttachments(vault(), ["C.md"])), [
    "only-c.png",
  ]);
});

test("an attachment deleted with the notes is not offered a second time", () => {
  assert.deepEqual(
    paths(unlinkedAttachments(vault(), ["A.md", "only-a.png"])),
    ["docs/spec.pdf"],
  );
});

test("a note that is not in the vault frees nothing", () => {
  assert.deepEqual(unlinkedAttachments(vault(), ["Missing.md"]), []);
});

test("a note with any case of the .markdown extension is never an attachment", () => {
  const index = memoryVaults({
    "A.md": "[b](B.markdown) [[C.MARKDOWN]] ![[D.Markdown]] ![[pic.png]]",
    "B.markdown": "",
    "C.MARKDOWN": "",
    "D.Markdown": "",
    "pic.png": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["A.md"])), ["pic.png"]);
});

test("an attachment whose file name another file in the vault shares is not offered", () => {
  const index = memoryVaults({
    "notes/A.md": "[paper](p.pdf)",
    "p.pdf": "",
    "notes/p.pdf": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["notes/A.md"])), []);
});

test("a same-named file that another note links is not freed either", () => {
  const index = memoryVaults({
    "notes/A.md": "[x](./p.pdf)",
    "notes/M.md": "[y](p.pdf)",
    "notes/p.pdf": "",
    "p.pdf": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["notes/A.md"])), []);
});

test("a file name differing only in case from another file is not offered", () => {
  const index = memoryVaults({
    "notes/A.md": "[paper](p.pdf)",
    "P.PDF": "",
    "notes/p.pdf": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["notes/A.md"])), []);
});

test("an attachment with a unique file name is offered", () => {
  const index = memoryVaults({
    "notes/A.md": "[paper](p.pdf) [x](my%20file.pdf)",
    "p.pdf": "",
    "my file.pdf": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["notes/A.md"])), [
    "my file.pdf",
    "p.pdf",
  ]);
});

test("deleting several notes offers the attachments they freed, never a .markdown note", () => {
  const index = memoryVaults({
    "A.md": "[b](B.markdown) ![[only-a.png]]",
    "C.md": "[b](B.markdown)",
    "B.markdown": "",
    "only-a.png": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["A.md", "C.md"])), [
    "only-a.png",
  ]);
});

test("a Markdown link frees the file a click on it opens: by name in any folder, in any case", () => {
  const index = memoryVaults({
    "notes/A.md": "[paper](P.PDF) [gone](old/q.pdf)",
    "docs/p.pdf": "",
    "docs/q.pdf": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["notes/A.md"])), [
    "docs/p.pdf",
  ]);
});

test("a Markdown link to a sibling file, as a click opens it, frees that file", () => {
  const index = memoryVaults({
    "notes/A.md": "[paper](p.pdf)",
    "notes/p.pdf": "",
  }).index;
  assert.deepEqual(paths(unlinkedAttachments(index, ["notes/A.md"])), [
    "notes/p.pdf",
  ]);
});

test("an attachment another note names in a property is kept, though that is no link", () => {
  for (const [value, isFreed] of [
    ['"![[My cover.png]]"', false],
    ['"see [[My Cover.png]]"', false],
    ["img/my%20cover.png", false],
    ["other.png", true],
  ] as const) {
    const index = memoryVaults({
      "A.md": "![[My cover.png]]",
      "B.md": `---\nbanner: ${value}\n---\n`,
      "My cover.png": "",
    }).index;
    const freed = paths(unlinkedAttachments(index, ["A.md"]));
    assert.deepEqual(freed, isFreed ? ["My cover.png"] : [], value);
    // Going away with the note that names it.
    assert.deepEqual(paths(unlinkedAttachments(index, ["A.md", "B.md"])), [
      "My cover.png",
    ]);
  }
});
