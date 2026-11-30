import assert from "node:assert/strict";
import test from "node:test";
import { clusterRows, leadingInset } from "./selection-ink";

test("a box already as short as the font is not inset", () => {
  assert.equal(leadingInset(16, 16), 0);
  assert.equal(leadingInset(16.4, 16), 0);
  assert.equal(leadingInset(16, 0), 0);
});

test("line-height leading is split equally above and below the font box", () => {
  // 16px font in a 24px (1.5) line box: 4px each side.
  assert.equal(leadingInset(24, 16), 4);
  assert.equal(leadingInset(28, 20), 4);
});

test("boxes that overlap vertically join into one row", () => {
  assert.deepEqual(
    clusterRows([
      { top: 10, bottom: 22 },
      { top: 12, bottom: 26 },
      { top: 40, bottom: 52 },
    ]),
    [
      { top: 10, bottom: 26 },
      { top: 40, bottom: 52 },
    ],
  );
});
