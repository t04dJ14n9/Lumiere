/** Where the card of a highlight goes. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { placeCard } from "../../src/shared/card-place";

const VIEW = { width: 1000, height: 800 };
const line = (top: number, left = 100) => ({ left, top, bottom: top + 16 });

test("under the highlight, or over it where there is more room", () => {
  assert.deepEqual(placeCard([line(100), line(116)], VIEW), {
    left: 100,
    top: 136,
    maxHeight: 320,
  });
  assert.deepEqual(placeCard([line(700, 900)], VIEW), {
    left: 572,
    bottom: 104,
    maxHeight: 320,
  });
});

test("over a highlight that leaves no room, inside the window", () => {
  const view = { width: 1000, height: 240 };
  assert.deepEqual(placeCard([line(-11), line(212)], view), {
    left: 100,
    bottom: 8,
    maxHeight: 224,
  });
  assert.deepEqual(placeCard([line(-500), line(2000)], VIEW), {
    left: 100,
    bottom: 8,
    maxHeight: 320,
  });
});
