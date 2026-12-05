import assert from "node:assert/strict";
import test from "node:test";
import { isPlausibleRow, withinRow } from "./caret-geometry";
import { isSingleRow } from "./selection-rows";

test("a two-row line counts as two rows even when its glyphs are as tall as a row", () => {
  // A table cell: line-height 20.8 px, two wrapped rows, a 21 px CJK glyph.
  assert.equal(isSingleRow(42, 20.8, 21), false);
  assert.equal(isSingleRow(20.8, 20.8, 21), true);
  // A list row made taller by inline code stays one row.
  assert.equal(isSingleRow(26.4, 24, 18), true);
  // No CSS line-height: the glyph stands in.
  assert.equal(isSingleRow(30, undefined, 24), true);
  assert.equal(isSingleRow(48, undefined, 24), false);
});

test("the caret takes a row band only when it is one row around the glyph", () => {
  const glyph = { top: 100, bottom: 121 };
  assert.equal(isPlausibleRow({ top: 98, bottom: 123 }, glyph), true);
  // Two merged rows: taller than 1.8 glyphs.
  assert.equal(isPlausibleRow({ top: 98, bottom: 140 }, glyph), false);
  // A band on another row.
  assert.equal(isPlausibleRow({ top: 130, bottom: 150 }, glyph), false);
});

test("an Obsidian caret is the glyph box, kept inside its row", () => {
  // A 19 px glyph box centred in a 24 px row stays as it is: 2.5 px of the
  // row's leading above and below.
  assert.deepEqual(
    withinRow({ top: 102.5, bottom: 121.5 }, { top: 100, bottom: 124 }),
    { top: 102.5, bottom: 121.5 },
  );
  // A box that pokes out of the row (an inline widget beside the caret) is cut.
  assert.deepEqual(
    withinRow({ top: 96, bottom: 130 }, { top: 100, bottom: 124 }),
    { top: 100, bottom: 124 },
  );
  // A glyph with no overlap with the row keeps its own box.
  assert.deepEqual(
    withinRow({ top: 130, bottom: 149 }, { top: 100, bottom: 124 }),
    { top: 130, bottom: 149 },
  );
});
