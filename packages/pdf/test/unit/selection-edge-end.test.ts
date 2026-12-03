import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPastEnd,
  nearestPage,
  type PageFrame,
} from "../../src/shared/selection-edge-end";

const page = (
  name: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
): PageFrame<string> => ({
  page: name,
  left,
  top,
  right,
  bottom,
});

test("the page under the point is the nearest", () => {
  const frames = [page("a", 0, 0, 300, 400), page("b", 0, 410, 300, 810)];
  assert.equal(nearestPage(frames, { x: 100, y: 500 }), "b");
});

test("a point below the paper has the page above it", () => {
  assert.equal(
    nearestPage([page("a", 0, 0, 300, 400)], { x: 100, y: 556 }),
    "a",
  );
});

test("a point in the gap between two pages has the nearer", () => {
  const frames = [page("a", 0, 0, 300, 400), page("b", 0, 410, 300, 810)];
  assert.equal(nearestPage(frames, { x: 100, y: 403 }), "a");
  assert.equal(nearestPage(frames, { x: 100, y: 407 }), "b");
});

test("of two pages side by side, a point below both has the one it is under", () => {
  const frames = [
    page("left", 0, 0, 300, 400),
    page("right", 310, 0, 610, 400),
  ];
  assert.equal(nearestPage(frames, { x: 500, y: 556 }), "right");
});

test("no pages, no page", () => {
  assert.equal(nearestPage([], { x: 0, y: 0 }), undefined);
});

test("held at the trailing edge, the pointer is past the text below its last character", () => {
  const end = { x: 200, y: 130 };
  assert.equal(isPastEnd(1, { x: 50, y: 556 }, end, "vertical"), true);
  assert.equal(isPastEnd(1, { x: 50, y: 100 }, end, "vertical"), false);
});

test("held at the leading edge, the pointer is past the text above its first character", () => {
  const end = { x: 80, y: 94 };
  assert.equal(isPastEnd(-1, { x: 50, y: 15 }, end, "vertical"), true);
  assert.equal(isPastEnd(-1, { x: 50, y: 300 }, end, "vertical"), false);
});

test("sideways, the reading axis is x", () => {
  const end = { x: 200, y: 130 };
  assert.equal(isPastEnd(1, { x: 700, y: 10 }, end, "horizontal"), true);
  assert.equal(isPastEnd(1, { x: 100, y: 900 }, end, "horizontal"), false);
});
