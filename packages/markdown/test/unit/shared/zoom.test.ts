import test from "node:test";
import assert from "node:assert/strict";
import {
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEPS,
  clampZoom,
  fitZoom,
  formatZoom,
  isUnzoomed,
  stepZoom,
  zoomByFactor,
  zoomSetting,
} from "../../../src/shared/zoom";
import { wheelZoomFactor } from "../../../src/shared/wheel-zoom";

test("the steps run from the smallest zoom to the largest, through 100", () => {
  assert.equal(ZOOM_STEPS[0], ZOOM_MIN);
  assert.equal(ZOOM_STEPS.at(-1), ZOOM_MAX);
  assert.ok(ZOOM_STEPS.includes(ZOOM_DEFAULT));
  assert.deepEqual(
    [...ZOOM_STEPS],
    [...ZOOM_STEPS].sort((a, b) => a - b),
  );
});

test("clampZoom holds a zoom between 25 % and 400 %", () => {
  assert.equal(clampZoom(10), 25);
  assert.equal(clampZoom(1000), 400);
  assert.equal(clampZoom(133), 133);
});

test("stepZoom steps through the list from a step", () => {
  assert.equal(stepZoom(100, 1), 110);
  assert.equal(stepZoom(100, -1), 90);
  assert.equal(stepZoom(25, 1), 33);
  assert.equal(stepZoom(400, -1), 300);
});

test("stepZoom from between steps goes to the next step in that direction", () => {
  assert.equal(stepZoom(133.4, 1), 150);
  assert.equal(stepZoom(133.4, -1), 125);
  assert.equal(stepZoom(26, -1), 25);
  assert.equal(stepZoom(399, 1), 400);
});

test("stepZoom holds at the ends", () => {
  assert.equal(stepZoom(400, 1), 400);
  assert.equal(stepZoom(25, -1), 25);
  assert.equal(stepZoom(1000, 1), 400);
  assert.equal(stepZoom(1, -1), 25);
});

test("stepZoom is not stopped by a wheel landing a hair off a step", () => {
  assert.equal(stepZoom(100.004, 1), 110);
  assert.equal(stepZoom(99.996, -1), 90);
});

test("zoomByFactor is continuous, to two decimals, and clamped", () => {
  assert.equal(zoomByFactor(100, 1.1), 110);
  assert.equal(zoomByFactor(100, 1.0123456), 101.23);
  assert.equal(zoomByFactor(390, 1.5), 400);
  assert.equal(zoomByFactor(30, 0.1), 25);
});

test("a wheel notch zooms by the shared wheel mapping", () => {
  const notch = wheelZoomFactor({ deltaY: -100, deltaMode: 0 });
  assert.equal(zoomByFactor(100, notch), 116.18);
  assert.equal(
    zoomByFactor(100, wheelZoomFactor({ deltaY: 0, deltaMode: 0 })),
    100,
  );
});

test("fitZoom shrinks what is wider than the column to the column", () => {
  assert.equal(fitZoom(1000, 500), 50);
  assert.equal(fitZoom(1500, 700), 46.66);
});

test("fitZoom never spills past the column, and never goes below the smallest zoom", () => {
  const percent = fitZoom(1500, 700);
  assert.ok((1500 * percent) / 100 <= 700);
  assert.equal(fitZoom(10_000, 700), ZOOM_MIN);
});

test("fitZoom sets 100 % when it already fits, or has nothing to go by", () => {
  assert.equal(fitZoom(400, 700), 100);
  assert.equal(fitZoom(700, 700), 100);
  assert.equal(fitZoom(undefined, 700), 100);
  assert.equal(fitZoom(1000, 0), 100);
});

test("zoomSetting clamps a number and answers the default for anything else", () => {
  assert.equal(zoomSetting(150), 150);
  assert.equal(zoomSetting(1000), 400);
  assert.equal(zoomSetting(-5), 25);
  assert.equal(zoomSetting(undefined), 100);
  assert.equal(zoomSetting("150"), 100);
  assert.equal(zoomSetting(Number.NaN), 100);
  assert.equal(zoomSetting(Infinity), 100);
});

test("isUnzoomed is true only at 100 %", () => {
  assert.equal(isUnzoomed(100), true);
  assert.equal(isUnzoomed(100.004), true);
  assert.equal(isUnzoomed(110), false);
  assert.equal(isUnzoomed(99), false);
});

test("formatZoom rounds to whole percents", () => {
  assert.equal(formatZoom(100), "100%");
  assert.equal(formatZoom(46.66), "47%");
});
