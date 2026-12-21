import test from "node:test";
import assert from "node:assert/strict";
import { canPreview, isPreviewHover } from "./controller";
test("page previews load only internal targets and fragments", () => {
  for (const href of ["Note", "../Folder/Note.md#Heading", "#^block"]) {
    assert.equal(canPreview(href), true);
  }
  for (const href of [
    "",
    "https://example.com",
    "//example.com",
    "data:text/html,x",
    "vscode://extension/path",
    "Meeting: notes",
  ]) {
    assert.equal(canPreview(href), false, href);
  }
});

test("a wikilink with a colon can be previewed; real URLs and Markdown schemes cannot", () => {
  assert.equal(canPreview("Meeting: notes", true), true);
  assert.equal(canPreview("100% done", true), true);
  assert.equal(canPreview("Note", true), true);
  for (const href of ["https://example.com", "//example.com", "vscode://x"]) {
    assert.equal(canPreview(href, true), false, href);
  }
  assert.equal(canPreview("Meeting: notes", false), false);
  assert.equal(canPreview("https://example.com", false), false);
});

test("hover previews need Mod on every editor surface, as Obsidian's editor source", () => {
  assert.equal(isPreviewHover({ metaKey: false, ctrlKey: false }), false);
  assert.equal(isPreviewHover({ metaKey: true, ctrlKey: false }), true);
  assert.equal(isPreviewHover({ metaKey: false, ctrlKey: true }), true);
});

test("note previews retain source offsets and disable embedded task edits", async () => {
  const { notePreview } = await import("./content");
  const source = "# First\nA\n\n# Second\n- [ ] task\n";
  const preview = notePreview(source, "Note#Second", "file:///vault/Note.md");
  assert.equal(preview.context.sourceLine, 3);
  assert.equal(preview.context.documentText, source);
  assert.equal(preview.context.documentUri, "file:///vault/Note.md");
  assert.equal(preview.context.taskLineCount, 0);
  assert.deepEqual(preview.context.ancestry, ["file:///vault/Note.md#Second"]);
  assert.match(preview.text, /# Second\n- \[ \] task/);
  assert.throws(
    () => notePreview(source, "Note#missing", "Note"),
    /Section not found/,
  );
});

test("scrolling can reach the end of a long note or heading, even across a fence", async () => {
  const { notePreview, firstScreen, PREVIEW_LIMIT } = await import("./content");
  const intro = "An introduction.\n\n".repeat(400);
  const fence = "~~~js\n" + "let x = 1;\n\n".repeat(600) + "~~~\n";
  const long = intro + fence + "\nFinal paragraph 漢字.";
  const preview = notePreview(long, "Note", "Note");
  assert.equal(preview.text, long);
  assert.equal(firstScreen(long), intro);
  assert.ok(firstScreen(long).length < PREVIEW_LIMIT);
  const section = notePreview(
    "# Start\n" + long + "\n\n# Next\nUnrelated",
    "Note#Start",
    "Note",
  );
  assert.ok(section.text.trimEnd().endsWith("Final paragraph 漢字."));
  assert.equal(section.context.readOnly, true);
  for (const block of [
    "$$\n" + "x\n\n".repeat(6000) + "$$",
    "中".repeat(16000),
    fence + "more".repeat(3000),
  ]) {
    assert.equal(firstScreen(block), block);
  }
});

test("preview labels decode valid escapes and preserve malformed targets", async () => {
  const { previewLabel } = await import("./popup");
  assert.equal(previewLabel("My%20Note#Heading"), "My Note#Heading");
  assert.equal(previewLabel("%E0%A4%A"), "%E0%A4%A");
});
