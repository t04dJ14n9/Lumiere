import assert from "node:assert/strict";
import { test } from "node:test";
import { ZenWatch } from "../../src/shared/zen";

test("full-screen zen ends when the window stops filling the screen, once", () => {
  const screen = { width: 1920, height: 1200 };
  const watch = new ZenWatch();
  assert.equal(watch.left(true, { width: 1440, height: 900 }, screen), false);
  assert.equal(watch.left(true, screen, screen), false);
  assert.equal(watch.left(true, { width: 1440, height: 900 }, screen), true);
  assert.equal(watch.left(true, { width: 1440, height: 900 }, screen), false);
});

test("a windowed zen, or no zen at all, is never reported as ended", () => {
  const screen = { width: 1920, height: 1200 };
  const watch = new ZenWatch();
  assert.equal(watch.left(true, { width: 1000, height: 700 }, screen), false);
  assert.equal(watch.left(true, { width: 1100, height: 700 }, screen), false);
  assert.equal(watch.left(false, screen, screen), false);
  assert.equal(watch.left(false, { width: 1000, height: 700 }, screen), false);
});
