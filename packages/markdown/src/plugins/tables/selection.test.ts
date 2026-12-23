import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { TableSelection } from "./selection";
import type { CellPosition, CellRange } from "../../markdown/tables/model";

/** A Shift press on `position` while `active` is the open cell. */
function shiftPress(active: CellPosition, position: CellPosition) {
  const globals = globalThis as { Node?: unknown; Element?: unknown };
  const saved = { Node: globals.Node, Element: globals.Element };
  globals.Node ??= class {};
  globals.Element ??= class {};
  const selected: CellRange[] = [];
  let prevented = false;
  try {
    const selection = Object.create(TableSelection.prototype);
    Object.assign(selection, {
      grid: {
        outer: { state: EditorState.create() },
        root: { focus() {} },
        position: () => position,
        model: { rows: [[{ text: "" }, { text: "" }]] },
        contentElement: () => ({}),
      },
      projection: { active, inner: undefined },
      positionInText: () => 0,
      drag: { begin() {} },
      select: (range: CellRange) => selected.push(range),
    });
    (selection as TableSelection).pointerDown({
      target: {},
      button: 0,
      isPrimary: true,
      shiftKey: true,
      preventDefault: () => (prevented = true),
    } as unknown as PointerEvent);
  } finally {
    globals.Node = saved.Node;
    globals.Element = saved.Element;
  }
  return { selected, prevented };
}

test("a Shift press on another cell selects from the open cell to it", () => {
  const anchor = { row: 0, column: 0 };
  const head = { row: 0, column: 1 };
  assert.deepEqual(shiftPress(anchor, head), {
    selected: [{ anchor, head }],
    prevented: true,
  });
  assert.deepEqual(shiftPress(head, head).selected, []);
});
