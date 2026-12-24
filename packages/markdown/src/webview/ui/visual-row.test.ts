import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { movesWithinLine } from "./visual-row";

/** A line wrapped every ten characters, 20px rows, and a line after it. */
function wrapped(head: number, moved: number): EditorView {
  const state = EditorState.create({
    doc: `${"x".repeat(30)}\nnext`,
    selection: { anchor: head },
  });
  return {
    state,
    moveVertically: () => ({ head: moved, assoc: 1 }),
    coordsAtPos: (position: number) => {
      const top = Math.min(2, Math.floor(position / 10)) * 20;
      return { top, bottom: top + 18, left: 0, right: 0 };
    },
  } as unknown as EditorView;
}

test("motion to another row of a wrapped line stays within the line", () => {
  assert.equal(movesWithinLine(wrapped(25, 15), -1), true);
  assert.equal(movesWithinLine(wrapped(5, 15), 1), true);
});

test("motion from the outermost row leaves the line", () => {
  // To the line's end or start on the same row, or onto another line.
  assert.equal(movesWithinLine(wrapped(5, 0), -1), false);
  assert.equal(movesWithinLine(wrapped(25, 30), 1), false);
  assert.equal(movesWithinLine(wrapped(25, 33), 1), false);
});
