import assert from "node:assert/strict";
import test from "node:test";
import {
  closeSeams,
  joinTouchingRuns,
  listIndentEnd,
  type Box,
} from "./selection-shape";

const box = (left: number, top: number, width: number, height = 24): Box => ({
  left,
  top,
  width,
  height,
});

test("a line's text and its line-break stub join into one run", () => {
  assert.deepEqual(joinTouchingRuns([box(94, 0, 259.3), box(353.4, 0, 4)]), [
    box(94, 0, 263.4),
  ]);
});

test("runs apart on a row, or on different rows, stay apart", () => {
  const apart = [box(10, 0, 20), box(60, 0, 20)];
  assert.deepEqual(joinTouchingRuns(apart), apart);
  const stacked = [box(10, 24, 20), box(10, 0, 20)];
  assert.deepEqual(joinTouchingRuns(stacked), [
    box(10, 0, 20),
    box(10, 24, 20),
  ]);
});

test("a list line's tint starts at its marker, after the indentation", () => {
  assert.equal(listIndentEnd("- top"), 0);
  assert.equal(listIndentEnd("    - nested"), 4);
  assert.equal(listIndentEnd("\t\t* tabs"), 2);
  assert.equal(listIndentEnd("  12. ordered"), 2);
  assert.equal(listIndentEnd("  3) ordered"), 2);
  assert.equal(listIndentEnd("    - [ ] task"), 4);
  assert.equal(listIndentEnd("    -"), 4);
});

test("lines that are not list items keep their leading whitespace tinted", () => {
  assert.equal(listIndentEnd("    code indented"), 0);
  assert.equal(listIndentEnd("  -not a marker"), 0);
  assert.equal(listIndentEnd("    ---"), 0);
  assert.equal(listIndentEnd("paragraph"), 0);
});

test("rows that fill their touching line boxes are left as they are", () => {
  const lines = [
    { top: 0, bottom: 24 },
    { top: 24, bottom: 48 },
  ];
  const boxes = [box(10, 0, 80, 24), box(10, 24, 60, 24)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});

test("a heading's padding gap is not closed", () => {
  const lines = [
    { top: 0, bottom: 24 },
    { top: 40, bottom: 64 },
  ];
  const boxes = [box(10, 0, 80, 24), box(10, 40, 80, 24)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});

/**
 * Geometry from official VS Code Host GUI on the first #998 fix: a
 * sentence starting mid-line, a thin stub at the left of the empty line, a
 * wide pill on that empty line, and a widget whose visible content starts
 * below its block edge.
 */
function afterShotSeam(widgetBox?: Box): {
  boxes: Box[];
  lines: Parameters<typeof closeSeams>[1];
} {
  const sentence = box(228, 0, 400);
  const stub = box(10, 24, 4);
  const pill = box(228, 24, 400);
  const boxes = widgetBox
    ? [sentence, stub, pill, widgetBox]
    : [sentence, stub, pill];
  return {
    boxes,
    lines: [
      { top: 0, bottom: 24 },
      { top: 24, bottom: 48, empty: true },
      { top: 48, bottom: 120, widget: true, edge: 56 },
    ],
  };
}

function assertOneOutlineToWidget(closed: Box[], widgetTop: number): void {
  // The sentence band itself meets the widget.
  const sentence = closed.find((item) => item.width >= 200 && item.left >= 200);
  assert.ok(sentence, "sentence band is present");
  assert.equal(sentence!.top, 0);
  assert.equal(sentence!.top + sentence!.height, widgetTop);
  // No leftover stub or separate wide pill on the empty line.
  for (const item of closed) {
    if (item === sentence) {
      continue;
    }
    const sitsOnEmptyLine: boolean =
      item.top > 0.1 && item.top + item.height < widgetTop - 0.1;
    assert.equal(
      sitsOnEmptyLine,
      false,
      `leftover empty-line pill at ${item.left},${item.top} ${item.width}x${item.height}`,
    );
  }
}

test("the text above closes against a following table widget", () => {
  const { boxes, lines } = afterShotSeam(box(10, 56, 200, 64));
  assertOneOutlineToWidget(closeSeams(boxes, lines), 56);
});

test("the text above closes against a following display-math widget", () => {
  // A centred formula that does not overlap the empty-line stub.
  const { boxes, lines } = afterShotSeam(box(300, 56, 80, 24));
  assertOneOutlineToWidget(closeSeams(boxes, lines), 56);
});

test("the text above closes against a following HTML widget", () => {
  const { boxes, lines } = afterShotSeam(box(10, 56, 160, 20));
  assertOneOutlineToWidget(closeSeams(boxes, lines), 56);
});

test("the text above closes against a still-rendered widget with no tint", () => {
  // Mid-drag: the widget stays on screen but is not itself a selection box.
  // Closing uses the widget's visible edge, not the block top (48).
  const { boxes, lines } = afterShotSeam();
  const closed = closeSeams(boxes, lines);
  assertOneOutlineToWidget(closed, 56);
  // The mid-line empty-line stub (no horizontal overlap) is not left behind.
  assert.equal(
    closed.some((item) => item.width <= 12 && item.left < 50),
    false,
  );
});

test("a heading's padding above a widget is still not closed", () => {
  const lines = [
    { top: 0, bottom: 24 },
    { top: 40, bottom: 120, widget: true, edge: 44 },
  ];
  const boxes = [box(10, 0, 80, 24), box(10, 44, 200, 60)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});

test("an unselected empty line between text and a widget is not filled", () => {
  // The empty line is not in `lines`, so the two content boxes do not touch.
  const lines = [
    { top: 0, bottom: 24 },
    { top: 48, bottom: 120, widget: true, edge: 56 },
  ];
  const boxes = [box(10, 0, 400, 24), box(10, 56, 200, 64)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});
