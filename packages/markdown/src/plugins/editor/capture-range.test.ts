import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveCapturedHead,
  resolveCapturedRange,
  shouldProjectCapture,
} from "./capture-range";

const main = { from: 80, to: 80 };
const projected = { from: 49, to: 65 };

test("Copy link and agent captures use the projected mermaid range", () => {
  assert.equal(shouldProjectCapture({}), true);
  assert.equal(shouldProjectCapture({ project: true }), true);
  assert.deepEqual(resolveCapturedRange(main, projected, true), projected);
  assert.equal(resolveCapturedHead(main.to, projected, true), projected.to);
});

test("a remembered projection is used after the live DOM selection is gone", () => {
  // The typographic selection is no longer in the DOM (command palette),
  // but projectSelection still returns the remembered mermaid range.
  assert.deepEqual(
    resolveCapturedRange({ from: 12, to: 12 }, projected, true),
    projected,
  );
  assert.equal(resolveCapturedHead(12, projected, true), projected.to);
});

test("writers use the CodeMirror selection even when a mermaid range is remembered", () => {
  assert.equal(shouldProjectCapture({ project: false }), false);
  assert.deepEqual(resolveCapturedRange(main, projected, false), main);
  assert.equal(resolveCapturedHead(main.to, projected, false), main.to);
});

test("without a projection, capture falls back to the editor selection", () => {
  assert.deepEqual(resolveCapturedRange(main, undefined, true), main);
  assert.equal(resolveCapturedHead(7, undefined, true), 7);
});
