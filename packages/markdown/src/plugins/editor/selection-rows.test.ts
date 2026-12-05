import assert from "node:assert/strict";
import test from "node:test";
import { clusterRows } from "./selection-rows";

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

test("rows come back top to bottom whatever the order of the boxes", () => {
  assert.deepEqual(
    clusterRows([
      { top: 40, bottom: 52 },
      { top: 10, bottom: 22 },
    ]),
    [
      { top: 10, bottom: 22 },
      { top: 40, bottom: 52 },
    ],
  );
});
