import assert from "node:assert/strict";
import { test } from "node:test";
import { joinLines } from "../../src/shared/line-rects";

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

test("the boxes of one line are one box, subscripts and superscripts included", () => {
  assert.deepEqual(
    joinLines([
      box(10, 100, 80, 12),
      box(90, 106, 5, 7), // a subscript
      box(97, 100, 100, 12),
      box(197, 97, 4, 6), // a footnote mark
      box(10, 114, 60, 12), // the next line
    ]),
    [box(10, 97, 191, 16), box(10, 114, 60, 12)],
  );
});

test("lines of vertical text, from right to left, stay apart", () => {
  const lines = [box(200, 50, 12, 300), box(180, 50, 12, 300)];
  assert.deepEqual(joinLines(lines), lines);
  assert.deepEqual(joinLines([]), []);
});
