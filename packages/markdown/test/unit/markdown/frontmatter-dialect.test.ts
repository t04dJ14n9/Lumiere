import assert from "node:assert/strict";
import test from "node:test";
import { EditorState, type ChangeSpec } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import {
  markdownLanguageSupport,
  markdownParser,
} from "../../../src/markdown/dialect";

/** The top-level blocks of `source` as `Name:from-to`. */
function blocks(source: string): string[] {
  const names: string[] = [];
  for (
    let node = markdownParser.parse(source).topNode.firstChild;
    node;
    node = node.nextSibling
  ) {
    names.push(`${node.name}:${node.from}-${node.to}`);
  }
  return names;
}

test("an opening fence with no closing fence is a rule, and the note's blocks parse", () => {
  assert.deepEqual(blocks("---\n# Visible body"), [
    "HorizontalRule:0-3",
    "ATXHeading1:4-18",
  ]);
  assert.deepEqual(blocks("---\ntitle: a\n\n# Heading\n"), [
    "HorizontalRule:0-3",
    "Paragraph:4-12",
    "ATXHeading1:14-23",
  ]);
  assert.deepEqual(blocks("---"), ["HorizontalRule:0-3"]);
  assert.deepEqual(blocks("---\n"), ["HorizontalRule:0-3"]);
});

test("only a whole `---` or `...` line closes a fence", () => {
  assert.deepEqual(blocks("---\nfoo\n\n--- x\n\n...x\n\n----\n"), [
    "HorizontalRule:0-3",
    "Paragraph:4-7",
    "Paragraph:9-14",
    "Paragraph:16-20",
    "HorizontalRule:22-26",
  ]);
});

test("a closed fence is frontmatter, closed by `---` or by `...`", () => {
  assert.deepEqual(blocks("---\ntitle: a\n---\n\n# H\n"), [
    "Frontmatter:0-16",
    "ATXHeading1:18-21",
  ]);
  assert.deepEqual(blocks("---\ntitle: a\n...\n\n# H\n"), [
    "Frontmatter:0-16",
    "ATXHeading1:18-21",
  ]);
  assert.deepEqual(blocks("---\n---"), ["Frontmatter:0-7"]);
  assert.deepEqual(blocks("---\ntitle: a\n--- \t\n# H"), [
    "Frontmatter:0-18",
    "ATXHeading1:19-22",
  ]);
});

test("a fence after a byte order mark or with CRLF line ends is frontmatter", () => {
  assert.deepEqual(blocks("\uFEFF---\ntitle: a\n---\n# H"), [
    "Frontmatter:0-17",
    "ATXHeading1:18-21",
  ]);
  assert.deepEqual(blocks("---\r\ntitle: a\r\n---\r\n\r\n# H\r\n"), [
    "Frontmatter:0-19",
    "ATXHeading1:22-26",
  ]);
  assert.deepEqual(blocks("---\r\n# Visible body\r\n"), [
    "HorizontalRule:0-4",
    "ATXHeading1:5-20",
  ]);
});

test("a closing fence is found wherever it falls among the text the search reads", () => {
  // Around the 4096-character window the search reads at a time, so the
  // closing line starts, ends and straddles it in turn.
  for (let length = 4080; length < 4110; length++) {
    const source = `---\n${"x".repeat(length)}\n---`;
    assert.deepEqual(
      blocks(source),
      [`Frontmatter:0-${source.length}`],
      `${length}`,
    );
  }
  const long = `---\n${"title: a\n".repeat(3000)}...`;
  assert.deepEqual(blocks(long), [`Frontmatter:0-${long.length}`]);
});

/** `source` after each edit in turn, parsed by CodeMirror's incremental parse. */
function afterEdits(source: string, edits: ChangeSpec[]) {
  let state = EditorState.create({
    doc: source,
    extensions: [markdownLanguageSupport()],
  });
  const whole = (tree: Tree) => {
    const names: string[] = [];
    tree.iterate({ enter: (node) => void names.push(node.name + node.from) });
    return names.join(" ");
  };
  return edits.map((changes) => {
    ensureSyntaxTree(state, state.doc.length, 1e9);
    state = state.update({ changes }).state;
    const tree = ensureSyntaxTree(state, state.doc.length, 1e9)!;
    const fresh = markdownParser.parse(state.doc.toString());
    assert.equal(whole(tree), whole(fresh), JSON.stringify(changes));
    return tree.topNode.firstChild?.name;
  });
}

/** More than a reuse gap (128) of text, with blank lines for reuse to stop at. */
const body = `${"word ".repeat(40)}\n\n${"more ".repeat(40)}\n\n# Heading\n\ntext\n`;

test("adding the closing fence, far below an unclosed opener, makes frontmatter", () => {
  const source = `---\n${body}`;
  assert.deepEqual(
    afterEdits(source, [
      { from: source.length, insert: "---\n" },
      { from: source.length, to: source.length + 4 },
      { from: source.length, insert: "...\n" },
    ]),
    ["Frontmatter", "HorizontalRule", "Frontmatter"],
  );
});

test("adding or removing a closing fence inside the frontmatter of a long note reparses it", () => {
  const source = `---\ntitle: a\n---\n\n${body}`;
  assert.deepEqual(
    afterEdits(source, [
      { from: 13, to: 17 },
      { from: 13, insert: "---\n" },
      { from: 4, insert: "---\n" },
    ]),
    ["HorizontalRule", "Frontmatter", "Frontmatter"],
  );
});

test("an edit below the frontmatter keeps its parsed block", () => {
  const source = `---\ntitle: a\n---\n\n${body}`;
  let state = EditorState.create({
    doc: source,
    extensions: [markdownLanguageSupport()],
  });
  const before = ensureSyntaxTree(state, state.doc.length, 1e9)!;
  state = state.update({
    changes: { from: source.length - 2, insert: "x" },
  }).state;
  const after = ensureSyntaxTree(state, state.doc.length, 1e9)!;
  assert.equal(after.topNode.firstChild!.name, "Frontmatter");
  assert.equal(after.topNode.firstChild!.tree, before.topNode.firstChild!.tree);
});
