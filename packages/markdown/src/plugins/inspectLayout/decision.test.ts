import test from "node:test";
import assert from "node:assert/strict";
import { grew, measuredPart } from "./decision";

const wide = { width: 1000, height: 700 };

test("a view that got wider or taller grew; one that stayed or shrank did not", () => {
  assert.equal(grew(wide, { width: 1200, height: 700 }), true);
  assert.equal(grew(wide, { width: 1000, height: 950 }), true);
  assert.equal(grew(wide, { width: 1200, height: 600 }), true);
  assert.equal(grew(wide, wide), false);
  assert.equal(grew(wide, { width: 800, height: 700 }), false);
  assert.equal(grew(wide, { width: 900, height: 500 }), false);
});

test("a part was open when closing it made the view grow", () => {
  assert.equal(measuredPart(wide, { width: 1200, height: 700 }), "open");
  assert.equal(measuredPart(wide, { width: 1000, height: 950 }), "open");
});

test("a part was closed when the view did not grow after the next resize or the time limit", () => {
  assert.equal(measuredPart(wide, wide), "closed");
});

test("a part is unknown when the view could not be measured before or after", () => {
  assert.equal(measuredPart(undefined, wide), "unknown");
  assert.equal(measuredPart(wide, undefined), "unknown");
  assert.equal(measuredPart(undefined, undefined), "unknown");
});
