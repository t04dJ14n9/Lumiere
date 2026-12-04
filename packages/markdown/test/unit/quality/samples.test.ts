import assert from "node:assert/strict";
import test from "node:test";
import { median, medians, sample, TIMING_RUNS } from "../../quality/samples";

test("the median ignores one slow run", () => {
  assert.equal(median([12, 11, 250, 13, 12]), 12);
  assert.equal(median([3]), 3);
  assert.equal(median([1, 4, 2, 3]), 2.5);
  assert.throws(() => median([]));
});

test("each key takes its own median", () => {
  assert.deepEqual(
    medians([
      { worst: 20, over50: 0 },
      { worst: 90, over50: 2 },
      { worst: 25, over50: 0 },
    ]),
    { worst: 25, over50: 0 },
  );
});

test("a sample runs the measurement TIMING_RUNS times in order", async () => {
  let calls = 0;
  const runs = await sample(async () => ++calls);
  assert.deepEqual(
    runs,
    Array.from({ length: TIMING_RUNS }, (_, index) => index + 1),
  );
});
