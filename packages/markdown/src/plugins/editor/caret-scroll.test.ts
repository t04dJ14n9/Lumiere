import assert from "node:assert/strict";
import test from "node:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { pinnedChromeHeight } from "./api";
import { caretClearance, caretScroll } from "./caret-scroll";

test("caret motion leaves context below sticky headings and above the bottom edge", () => {
  assert.deepEqual(caretClearance(800, 24, 73), { top: 145, bottom: 72 });
  assert.deepEqual(caretClearance(800, 16, 0), { top: 48, bottom: 48 });
  assert.deepEqual(caretClearance(120, 24, 24), { top: 42, bottom: 18 });
  assert.deepEqual(caretClearance(0, 24, 0), { top: 0, bottom: 0 });
});

test("only the requested pane's nearest caret reveal gets the extra margin", () => {
  const state = EditorState.create({
    doc: "abc",
    selection: { anchor: 1 },
    extensions: [caretScroll(), pinnedChromeHeight.of(() => 48)],
  });
  const view = {
    state,
    defaultLineHeight: 24,
    scrollDOM: { clientHeight: 800 },
  } as EditorView;
  const reveal = state.facet(EditorView.scrollHandler)[0]!;
  const margins = state.facet(EditorView.scrollMargins)[0]!;
  const options = {
    x: "nearest",
    y: "nearest",
    xMargin: 5,
    yMargin: 5,
  } as const;
  assert.equal(reveal(view, state.selection.main, options), false);
  assert.equal(margins({ ...view } as EditorView), null);
  assert.deepEqual(margins(view), { top: 120, bottom: 72 });
  assert.equal(margins(view), null);
  for (const y of ["start", "center", "end"] as const) {
    reveal(view, state.selection.main, { ...options, y });
    assert.equal(margins(view), null);
  }
  reveal(view, EditorSelection.cursor(2), options);
  assert.equal(margins(view), null);
  reveal(view, EditorSelection.range(0, 1), options);
  assert.equal(margins(view), null);
});
