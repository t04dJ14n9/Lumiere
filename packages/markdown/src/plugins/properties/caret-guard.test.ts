import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { markdownParser } from "../../markdown/dialect";
import { frontmatterBodyStart, propertyCaretGuard } from "./caret-guard";

const start = (source: string) =>
  frontmatterBodyStart(Text.of(source.split("\n")));

test("the body starts after the closing fence line", () => {
  assert.equal(start("---\ntitle: T\n---\nBody"), 17);
  assert.equal(start("---\na: 1\n...\nBody"), 13);
  assert.equal(start("---\n---\n\nBody"), 8);
});

test("a block with nothing after it ends at the end of the note", () => {
  assert.equal(start("---\na: 1\n---"), 12);
  assert.equal(start("---\na: 1\n---\n"), 13);
});

test("an unclosed or misplaced block is not properties", () => {
  assert.equal(start("---\na: 1\nBody"), undefined);
  assert.equal(start("\n---\na: 1\n---\n"), undefined);
  assert.equal(start("Body"), undefined);
  assert.equal(start("---"), undefined);
});

test("a line is a closing fence only as the Markdown dialect reads it", () => {
  assert.equal(start("---\na: 1\n--- \t\nBody"), 15);
  assert.equal(start("---\na: 1\n... \nBody"), 14);
  for (const closing of ["---\u00A0", "...\u00A0", "--- x", "----", " ---"]) {
    assert.equal(start(`---\n# Visible\n${closing}\nBody`), undefined, closing);
  }
});

test("Markdown below an opener the dialect leaves as a rule can hold the caret and take typing", () => {
  const doc = "---\n# Visible\n---\u00A0\nbody";
  assert.equal(
    markdownParser.parse(doc).topNode.getChild("Frontmatter"),
    null,
    "the dialect makes no frontmatter here",
  );
  let state = EditorState.create({
    doc,
    extensions: [propertyCaretGuard(() => true)],
  });
  state = state.update({ selection: { anchor: 6 }, userEvent: "select" }).state;
  assert.equal(state.selection.main.head, 6);
  state = state.update({
    changes: { from: 6, insert: "x" },
    userEvent: "input.type",
  }).state;
  assert.equal(state.doc.toString(), "---\n# xVisible\n---\u00A0\nbody");
});
