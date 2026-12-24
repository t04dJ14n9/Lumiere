import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { documentTree } from "../../../src/plugins/livePreview/document-tree";
import { inlineDecorations } from "../../../src/plugins/livePreview/inline";
import { inlineRenderers } from "../../../src/plugins/livePreview/registry";
import { wikiLinkRenderer } from "../../../src/plugins/links/webview";
import {
  outsideMarks,
  takeHiddenMarks,
} from "../../../src/plugins/livePreview/hidden-marks";

/** A note drawn with no caret, as an unfocused one is. */
function drawn(doc: string) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(doc.length),
    extensions: [documentTree, inlineRenderers.of(wikiLinkRenderer)],
  });
  return {
    state,
    hidden: inlineDecorations(state, [{ from: 0, to: doc.length }]),
  };
}

/** `marked` shows the click as `^` and where the caret goes as `¦`. */
function assertClick(marked: string) {
  const at = marked.replace("¦", "").indexOf("^");
  const goes = marked.replace("^", "").indexOf("¦");
  const doc = marked.replace(/[¦^]/g, "");
  const { state, hidden } = drawn(`${doc}\n\nend`);
  assert.equal(outsideMarks(state, hidden, at), goes, marked);
}

test("a click at the edge of hidden marks puts the caret outside them", () => {
  for (const marked of [
    "a ¦**^bold** b",
    "a **bold^**¦ b",
    "a ¦**_^中文_** b",
    "a **_😀^_**¦ b",
    "a ¦==🔵^blue== b",
    "a ¦`^code` b",
    "a ¦[^text](https://x.org) b",
    "a [text^](https://x.org)¦ b",
    "a ¦[[^Note]] b",
    "a [[Note|alias^]]¦ b",
    "a¦\\^*b",
    "## ¦**^Title**",
    "> - ¦~~^gone~~",
    "a ¦<u>^under</u> b",
  ]) {
    assertClick(marked);
  }
});

test("a click inside a span, or before a heading's text, stays where it landed", () => {
  for (const marked of [
    "a **bo¦^ld** b",
    "## ¦^Title",
    "> ¦^quote",
    "a\\*¦^b",
    "a ^¦ b",
  ]) {
    assertClick(marked);
  }
  // Between two spans: outside the one clicked, not inside the next.
  assertClick("**a^**¦_b_");
});

test("a drag over a span's whole visible text takes its marks, part of it stays inside", () => {
  const selected = (marked: string) => {
    const from = marked.indexOf("{");
    const to = marked.indexOf("}") - 1;
    const doc = marked.replace(/[{}]/g, "");
    const { state, hidden } = drawn(`${doc}\n\nend`);
    const range = takeHiddenMarks(
      state,
      hidden,
      EditorSelection.range(to, from),
    );
    assert.ok(range.anchor >= range.head, "keeps its direction");
    return doc.slice(range.from, range.to);
  };
  assert.equal(selected("a **{bold}** b"), "**bold**");
  assert.equal(selected("a **{bo}ld** b"), "bo");
  assert.equal(selected("a {**bo}ld** b"), "bo");
  assert.equal(selected("{a **bold}** b"), "a **bold**");
  assert.equal(selected("a **_{x}_** b"), "**_x_**");
  assert.equal(
    selected("a [{text}](https://x.org) b"),
    "[text](https://x.org)",
  );
  assert.equal(selected("a [[{Note}]] b"), "[[Note]]");
  assert.equal(selected("a {plain} b"), "plain");
});

/** The text a drag from `{` to `}` leaves selected. */
function dragged(marked: string): string {
  const from = marked.indexOf("{");
  const to = marked.indexOf("}") - 1;
  const doc = marked.replace(/[{}]/g, "");
  const { state, hidden } = drawn(`${doc}\n\nend`);
  const range = takeHiddenMarks(state, hidden, EditorSelection.range(from, to));
  return state.sliceDoc(range.from, range.to);
}

test("a drag that takes none of a span's text ends outside the span", () => {
  // Either side of the marks the end fell on.
  assert.equal(dragged("{xx **}bold** yy"), "xx ");
  assert.equal(dragged("{xx }**bold** yy"), "xx ");
  assert.equal(dragged("xx **bold{** yy}"), " yy");
  assert.equal(dragged("xx **bold**{ yy}"), " yy");
  assert.equal(dragged("{xx [}link](https://x.org) yy"), "xx ");
  assert.equal(dragged("xx [link{](https://x.org) yy}"), " yy");
  assert.equal(dragged("xx <u>under{</u> yy}"), " yy");
  assert.equal(dragged("{xx <u>}under</u> yy"), "xx ");
  assert.equal(dragged("{zz **_}x_ y**"), "zz ");
});

test("a drag over several lines takes the marks an end stops at", () => {
  assert.equal(dragged("{start\n\nxx **bold}** yy"), "start\n\nxx **bold**");
  assert.equal(dragged("**{bold** yy\n\nend}"), "**bold** yy\n\nend");
  // Past a span's text, or before it, the end stays out of the span.
  assert.equal(dragged("aa **bold{** yy\n\nend}"), " yy\n\nend");
  assert.equal(dragged("{aa\n\nxx **}bold** yy"), "aa\n\nxx ");
  // Inside the text it stays where it is.
  assert.equal(dragged("**bo{ld** yy\n\nxx **bo}ld**"), "ld** yy\n\nxx **bo");
});
