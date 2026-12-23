import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { multipleCarets } from "./multiple-carets";

const state = EditorState.create({
  doc: "alpha\nbeta\ngamma",
  extensions: [multipleCarets],
});

/** The selection a drag from offset 1 to offset 12 makes, if it is a column. */
function drag(keys: Partial<MouseEvent>) {
  const view = {
    state,
    posAtCoords: ({ y }: { y: number }) => y,
  } as unknown as EditorView;
  const at = (clientY: number) =>
    ({ clientX: 0, clientY, ...keys }) as MouseEvent;
  const style = state
    .facet(EditorView.mouseSelectionStyle)
    .map((make) => make(view, at(1)))
    .find(Boolean);
  return style
    ?.get(at(12), false, false)
    .ranges.map((range) => [range.from, range.to]);
}

test("Shift+Alt drag and a middle-button drag select a column", () => {
  const column = [
    [1, 1],
    [7, 7],
    [12, 12],
  ];
  assert.deepEqual(drag({ button: 0, altKey: true, shiftKey: true }), column);
  assert.deepEqual(drag({ button: 1 }), column);
});

test("on Linux the middle button stays the browser's paste", () => {
  const view = { navigator: { platform: "Linux x86_64" } } as Window;
  assert.equal(drag({ button: 1, view }), undefined);
});

test("Alt-click alone still adds a caret, and other presses stay plain", () => {
  const adds = (keys: Partial<MouseEvent>) =>
    state.facet(EditorView.clickAddsSelectionRange)[0]!(keys as MouseEvent);
  assert.equal(adds({ altKey: true }), true);
  assert.equal(adds({ altKey: true, shiftKey: true }), false);
  assert.equal(drag({ button: 0, altKey: true }), undefined);
  assert.equal(drag({ button: 0, shiftKey: true }), undefined);
  assert.equal(drag({ button: 2 }), undefined);
});
