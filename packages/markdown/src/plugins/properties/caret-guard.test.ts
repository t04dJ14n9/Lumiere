import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { markdownParser } from "../../markdown/dialect";
import { metadata } from "../../markdown/metadata";
import {
  CLOSING_FENCE,
  headerParts,
} from "../../markdown/properties/header-parts";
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
  // Any blank closes it, a no-break space too, as the dialect always read it.
  assert.equal(start("---\na: 1\n---\u00A0\nBody"), 14);
  assert.equal(start("---\na: 1\n...\u2028\nBody"), 14);
  for (const closing of ["--- x", "----", " ---", "-- -", "---\u00A0x"]) {
    assert.equal(start(`---\n# Visible\n${closing}\nBody`), undefined, closing);
  }
});

test("the guard, the parser and headerParts read the same closing line", () => {
  const closings = [
    "---",
    "--- ",
    "---\t",
    "...",
    "... \t",
    "---\u00A0",
    "...\u00A0",
    "---\u2028",
    "---\r# Body",
    "--- x",
    "----",
    "-- -",
    " ---",
    "\u00A0---",
  ];
  for (const closing of closings) {
    const source = ["---", "# Visible body", closing, "after"].join("\n");
    const isParsed =
      markdownParser.parse(source).topNode.firstChild?.name === "Frontmatter";
    const isGuarded = start(source) !== undefined;
    assert.deepEqual(
      [isParsed, headerParts(source) !== undefined],
      [isGuarded, isGuarded],
      JSON.stringify(closing),
    );
  }
});

test("a closing line with a no-break space ends the header at the first fence", () => {
  // A later rule does not extend it: the header is what the first fence closes.
  const source = "---\ntitle: a\n---\u00A0\n# Heading\n\nText\n\n---\nmore\n";
  const end = source.indexOf("# Heading");
  assert.equal(start(source), end);
  assert.equal(headerParts(source)?.end, end);
  assert.equal(
    markdownParser.parse(source).topNode.firstChild?.to,
    end - 1,
    "the Frontmatter node ends at the first fence",
  );
});

test("Markdown below an opener the dialect leaves as a rule can hold the caret and take typing", () => {
  const doc = "---\n# Visible\n--- x\nbody";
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
  assert.equal(state.doc.toString(), "---\n# xVisible\n--- x\nbody");
});

test("a lone CR after the fence starts the editable Markdown body", () => {
  const source = "---\naliases: [Project]\ntags: [work]\n---\r# Body\n";
  const body = source.indexOf("# Body");
  assert.equal(headerParts(source)?.end, body);
  assert.equal(start(source), body);
  const tree = markdownParser.parse(source);
  assert.equal(tree.topNode.getChild("Frontmatter")?.to, body - 1);
  assert.equal(tree.topNode.getChild("ATXHeading1")?.from, body);
  const note = metadata(source);
  assert.deepEqual(note.aliases, ["Project"]);
  assert.deepEqual(
    note.tags.map(({ tag }) => tag),
    ["work"],
  );
});

test("typing below Properties skips fence matching on a large property value", (t) => {
  const property = "description: " + "x".repeat(4 * 1024 * 1024);
  const doc = ["---", property, "---", "# Body"].join("\n");
  const state = EditorState.create({
    doc,
    extensions: [propertyCaretGuard(() => true)],
  });
  const match = t.mock.method(CLOSING_FENCE, "exec");
  const edit = state.update({
    changes: { from: doc.length, insert: "!" },
    userEvent: "input.type",
  });
  assert.equal(edit.newDoc.length, doc.length + 1);
  assert.ok(match.mock.calls.every((call) => call.arguments[0] !== property));
});
