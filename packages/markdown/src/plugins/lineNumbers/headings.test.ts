import assert from "node:assert/strict";
import test from "node:test";
import {
  codeFolding,
  ensureSyntaxTree,
  foldEffect,
  unfoldEffect,
} from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { markdownLanguageSupport } from "../../markdown/dialect";
import { documentTree } from "../livePreview/api";
import { headingGutterClasses, headingLines } from "./headings";

function gutterClasses(doc: string): { line: number; cls: string }[] {
  const created = EditorState.create({
    doc,
    extensions: [markdownLanguageSupport()],
  });
  // A new state holds the tree parsed within the creation budget, which a
  // busy machine can end before the last line. Finish the parse, then take
  // a state whose syntax tree is the finished one: `headingLines` reads it.
  assert.ok(ensureSyntaxTree(created, doc.length, 5000));
  const state = created.update({}).state;
  const found: { line: number; cls: string }[] = [];
  headingLines(state).between(0, doc.length, (from, _to, marker) => {
    found.push({
      line: state.doc.lineAt(from).number,
      cls: marker.elementClass,
    });
  });
  return found;
}

test("a heading's number on line 1 is marked as the first line, so it gets no padding above", () => {
  assert.deepEqual(gutterClasses("# Title\n\ntext\n\n## Section"), [
    { line: 1, cls: "md-h1-gutter is-first-line" },
    { line: 5, cls: "md-h2-gutter" },
  ]);
});

test("a note that starts with text marks no line as the first heading", () => {
  assert.deepEqual(gutterClasses("text\n\n# Title"), [
    { line: 3, cls: "md-h1-gutter" },
  ]);
});

test("a heading one empty line after a heading numbers without the space above", () => {
  const padded = (doc: string) =>
    gutterClasses(doc)
      .filter(({ cls }) => /^md-h\d-gutter$/.test(cls))
      .map(({ line }) => line);
  assert.deepEqual(
    padded("text\n\n# A\n\n## B\n\n\n## C\ntext\n\n## D"),
    [3, 8, 11],
  );
  // A quoted or listed heading above does not count.
  assert.deepEqual(
    padded("x\n\n> # A\n\n# B\n\ntext\n\n- # C\n\n# D"),
    [5, 9, 11],
  );
  assert.deepEqual(padded("x\n\n```\n# code\n```\n\n# B"), [7]);
});

test("the space above a heading's number follows edits to the lines above", () => {
  let state = EditorState.create({
    doc: "x\n\n# A\n\n## B",
    extensions: [documentTree, headingGutterClasses],
  });
  const classOfB = () => {
    let found = "";
    state
      .field(headingGutterClasses)
      .between(0, state.doc.length, (from, _, m) => {
        if (state.doc.lineAt(from).text === "## B") {
          found = m.elementClass;
        }
      });
    return found;
  };
  const change = (from: number, to: number, insert: string) => {
    state = state.update({ changes: { from, to, insert } }).state;
  };
  assert.equal(classOfB(), "md-h2-gutter is-unpadded");
  change(3, 5, "");
  assert.equal(classOfB(), "md-h2-gutter");
  change(3, 3, "# ");
  assert.equal(classOfB(), "md-h2-gutter is-unpadded");
  change(7, 7, "\n");
  assert.equal(classOfB(), "md-h2-gutter");
  change(7, 8, "");
  assert.equal(classOfB(), "md-h2-gutter is-unpadded");
});

test("a quoted heading numbers without the space above", () => {
  assert.deepEqual(gutterClasses("x\n\n> ## A\n>\n> > ### B\n\n- ## C"), [
    { line: 3, cls: "md-h2-gutter is-unpadded" },
    { line: 5, cls: "md-h3-gutter is-unpadded" },
    { line: 7, cls: "md-list-gutter" },
    { line: 7, cls: "md-h2-gutter" },
  ]);
});

test("a folded empty line gives the next heading its space back", () => {
  let state = EditorState.create({
    doc: "x\n\n## A\n\n## B",
    extensions: [documentTree, codeFolding(), headingGutterClasses],
  });
  const classOfB = () => {
    let found = "";
    state
      .field(headingGutterClasses)
      .between(state.doc.line(5).from, state.doc.length, (_from, _to, m) => {
        found = m.elementClass;
      });
    return found;
  };
  // The section of "## A" is the empty line: folding it hides that line.
  const section = { from: state.doc.line(3).to, to: state.doc.line(4).to };
  state = state.update({ effects: foldEffect.of(section) }).state;
  assert.equal(classOfB(), "md-h2-gutter");
  state = state.update({ effects: unfoldEffect.of(section) }).state;
  assert.equal(classOfB(), "md-h2-gutter is-unpadded");
});
