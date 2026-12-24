import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { editorFocus, setEditorFocus } from "../../webview/ui/editor-focus";
import { documentTree } from "./document-tree";
import { inlineDecorations } from "./inline";
import { isLiteralHtml } from "./inline-html";

/** The note's text as painted: what the decorations replace is left out. */
function painted(doc: string, caret: number, hasFocus: boolean): string {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(caret),
    extensions: [documentTree, editorFocus],
  }).update({ effects: setEditorFocus.of(hasFocus) }).state;
  const chars = doc.split("");
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (value.point && from < to) {
        chars.fill("", from, to);
      }
    },
  );
  return chars.join("");
}

test("without the focus the note is drawn as if it had no caret", () => {
  for (const [doc, rendered] of [
    ["## Title **bold**", "Title bold"],
    ["> quote *em*", "quote em"],
    ["a \\* `code` ==mark== ~~gone~~", "a * code mark gone"],
    ["[text](https://x.org) <u>under</u>", "text under"],
  ] as const) {
    for (let at = 0; at <= doc.length; at++) {
      assert.equal(painted(doc, at, false), rendered, `${doc}, caret ${at}`);
    }
  }
  assert.equal(painted("a **bold**", 5, true), "a **bold**");
});

test("an unclosed fence hides nothing", () => {
  const doc = "```js\nx\nstill code";
  assert.equal(painted(doc, 0, false), doc);
});

test("elements that must stay as source do, in a block and in a line", () => {
  for (const source of [
    "<embed src=x>",
    '<link rel="x">',
    "<META charset=utf-8>",
    "<object></object>",
    "<script>x()</script>",
    "  <style>a {}</style>",
    "<webview></webview>",
  ]) {
    assert.equal(isLiteralHtml(source), true, source);
  }
  for (const source of ["<div>x</div>", "<scripted>", "<iframe></iframe>"]) {
    assert.equal(isLiteralHtml(source), false, source);
  }
});

/** The quote marks shown, and each quote line's style, with a caret at `caret`. */
function quoteLines(doc: string, caret: number) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(caret),
    extensions: [documentTree],
  });
  const marks: string[] = [];
  const styles: string[] = [];
  inlineDecorations(state, [{ from: 0, to: doc.length }]).between(
    0,
    doc.length,
    (from, to, value) => {
      if (value.spec.class === "md-quote-mark") {
        marks.push(doc.slice(from, to));
      }
      const style = value.spec.attributes?.style as string | undefined;
      if (style?.startsWith("--quote")) {
        styles.push(style);
      }
    },
  );
  return { marks, styles };
}

test("a quote line says how many marks it writes, so the text stays put", () => {
  assert.deepEqual(quoteLines("> > deep\n> lazy", 5), {
    marks: ["> ", "> "],
    styles: ["--quote-depth: 2", "--quote-depth: 2; --quote-marks: 1"],
  });
  // A list marker before the marks does not make the line a lazy one.
  for (const [doc, depth] of [
    ["- > text", 1],
    ["1. > text", 1],
    ["- > > text", 2],
  ] as const) {
    assert.deepEqual(
      quoteLines(doc, doc.length).styles,
      [`--quote-depth: ${depth}`],
      doc,
    );
  }
});
