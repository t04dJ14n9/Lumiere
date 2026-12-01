import assert from "node:assert/strict";
import test from "node:test";
import {
  closeSeams,
  joinTouchingRuns,
  listIndentEnd,
  shapeSelection,
  squareAtCarets,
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

test("a one-row selection rounds every corner", () => {
  assert.deepEqual(shapeSelection([box(10, 0, 100)])[0]!.square, []);
});

test("stacked rows round only the outline of the block", () => {
  // A selection starting mid-line, a full middle line, and a shorter end.
  const [first, middle, last] = shapeSelection([
    box(200, 0, 300),
    box(10, 24, 600),
    box(10, 48, 150),
  ]);
  assert.deepEqual(first!.square, ["bl", "br"]);
  assert.deepEqual(middle!.square, ["bl"]);
  assert.deepEqual(last!.square, ["tl", "tr"]);
});

test("a nested line inside the line above squares only its top corners", () => {
  const [parent, nested] = shapeSelection([box(83, 0, 380), box(129, 24, 300)]);
  assert.deepEqual(parent!.square, []);
  assert.deepEqual(nested!.square, ["tl", "tr"]);
});

test("rows separated by a gap (a heading's padding) round on their own", () => {
  const shaped = shapeSelection([box(10, 0, 100), box(10, 40, 100)]);
  assert.deepEqual(
    shaped.map((part) => part.square),
    [[], []],
  );
});

test("a neighbour that only grazes a corner leaves it rounded", () => {
  // The row below starts 2 px before this row's right edge: under a radius.
  const [upper] = shapeSelection([box(10, 0, 100), box(108, 24, 50)]);
  assert.deepEqual(upper!.square, []);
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

test("the corners beside a caret are square, the far side stays round", () => {
  const box = { left: 100, top: 10, width: 80, height: 20, square: [] };
  const atEnd = squareAtCarets([box], [{ x: 180, y: 20 }], 2)[0]!;
  assert.deepEqual([...atEnd.square].sort(), ["br", "tr"]);
  const atStart = squareAtCarets([box], [{ x: 100, y: 20 }], 2)[0]!;
  assert.deepEqual([...atStart.square].sort(), ["bl", "tl"]);
  // A caret on another row, or well inside the box, changes nothing.
  assert.deepEqual(
    squareAtCarets([box], [{ x: 180, y: 60 }], 2)[0]!.square,
    [],
  );
  assert.deepEqual(
    squareAtCarets([box], [{ x: 140, y: 20 }], 2)[0]!.square,
    [],
  );
  // Vim's visual caret sits one character inside the tinted end.
  const visual = squareAtCarets([box], [{ x: 172, y: 20 }], 8)[0]!;
  assert.deepEqual([...visual.square].sort(), ["br", "tr"]);
});

test("a short parent over a longer indented child is one outline", () => {
  const [parent, child] = shapeSelection([box(83, 0, 120), box(129, 24, 400)]);
  assert.deepEqual(parent!.square, ["br"]);
  assert.deepEqual(child!.square, ["tl"]);
});

test("touching selected lines close the typographic gap at their seam", () => {
  const lines = [
    { top: 0, bottom: 24 },
    { top: 24, bottom: 48 },
  ];
  // Font boxes sit inside each line box, leaving leading above and below.
  const closed = closeSeams([box(10, 4, 80, 16), box(10, 28, 80, 16)], lines);
  assert.equal(closed[0]!.top, 4);
  assert.equal(closed[0]!.top + closed[0]!.height, 24);
  assert.equal(closed[1]!.top, 24);
  assert.equal(closed[1]!.top + closed[1]!.height, 44);
});

test("a heading's padding gap is not closed", () => {
  const lines = [
    { top: 0, bottom: 24 },
    { top: 40, bottom: 64 },
  ];
  const boxes = [box(10, 4, 80, 16), box(10, 44, 80, 16)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});

test("boxes that do not overlap horizontally are not seamed", () => {
  const lines = [
    { top: 0, bottom: 24 },
    { top: 24, bottom: 48 },
  ];
  const boxes = [box(10, 4, 40, 16), box(80, 28, 40, 16)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});

test("only the last row of a wrapped line is seamed to the line below", () => {
  const lines = [
    { top: 0, bottom: 48 },
    { top: 48, bottom: 120 },
  ];
  const closed = closeSeams(
    [
      box(10, 4, 80, 16),
      box(10, 28, 300, 16),
      box(10, 52, 290, 16),
      box(10, 76, 200, 16),
      box(10, 100, 310, 16),
    ],
    lines,
  );
  // Interior wrapped rows keep their typographic edges.
  assert.equal(closed[0]!.top, 4);
  assert.equal(closed[0]!.top + closed[0]!.height, 20);
  assert.equal(closed[3]!.top, 76);
  assert.equal(closed[4]!.top, 100);
  // Only the last row above and the first below meet at the seam.
  assert.equal(closed[1]!.top + closed[1]!.height, 48);
  assert.equal(closed[2]!.top, 48);
});

/**
 * After-shot geometry from official VS Code Host GUI on the first #998
 * fix: typographic sentence starting mid-line, a thin stub at the left
 * of the empty line, a wide typographic pill on that empty line, and a
 * widget whose visible content starts below its block edge.
 */
function afterShotSeam(widgetBox?: Box): {
  boxes: Box[];
  lines: Parameters<typeof closeSeams>[1];
} {
  const sentence = box(228, 4, 400, 16);
  const stub = box(10, 28, 4, 16);
  const pill = box(228, 28, 400, 16);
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
  // The typographic sentence band itself meets the widget.
  const sentence = closed.find((item) => item.width >= 200 && item.left >= 200);
  assert.ok(sentence, "sentence band is present");
  assert.equal(sentence!.top, 4);
  assert.equal(sentence!.top + sentence!.height, widgetTop);
  // No leftover stub or separate wide pill on the empty line.
  for (const item of closed) {
    if (item === sentence) {
      continue;
    }
    const sitsOnEmptyLine: boolean =
      item.top > 4 + 0.1 && item.top + item.height < widgetTop - 0.1;
    assert.equal(
      sitsOnEmptyLine,
      false,
      `leftover empty-line pill at ${item.left},${item.top} ${item.width}x${item.height}`,
    );
  }
}

test("typographic leading closes against a following table widget", () => {
  const { boxes, lines } = afterShotSeam(box(10, 56, 200, 64));
  assertOneOutlineToWidget(closeSeams(boxes, lines), 56);
});

test("typographic leading closes against a following display-math widget", () => {
  // A centred formula that does not overlap the empty-line stub.
  const { boxes, lines } = afterShotSeam(box(300, 56, 80, 24));
  assertOneOutlineToWidget(closeSeams(boxes, lines), 56);
});

test("typographic leading closes against a following HTML widget", () => {
  const { boxes, lines } = afterShotSeam(box(10, 56, 160, 20));
  assertOneOutlineToWidget(closeSeams(boxes, lines), 56);
});

test("typographic leading closes against a still-rendered widget with no tint", () => {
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
  const boxes = [box(10, 4, 80, 16), box(10, 44, 200, 60)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});

test("an unselected empty line between text and a widget is not filled", () => {
  // The empty line is not in `lines`, so the two content boxes do not touch.
  const lines = [
    { top: 0, bottom: 24 },
    { top: 48, bottom: 120, widget: true, edge: 56 },
  ];
  const boxes = [box(10, 4, 400, 16), box(10, 56, 200, 64)];
  assert.deepEqual(closeSeams(boxes, lines), boxes);
});
