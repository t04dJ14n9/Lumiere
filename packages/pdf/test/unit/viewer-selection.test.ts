import assert from "node:assert/strict";
import { test } from "node:test";
import { PdfSelectionState } from "../../src/host/viewer/selection";
import { createPdfViewId } from "../../src/host/viewer/view-id";

test("a text selection keeps the passages the viewer reported with it; a region has none", () => {
  const state = new PdfSelectionState();
  const text = {
    kind: "text" as const,
    text: "a b",
    pages: [
      { page: 2, rects: [[0, 0, 1, 1]] as [number, number, number, number][] },
    ],
  };
  const passages = [{ page: 2, fragment: { textStart: "a b" } }];
  state.set(text, "file-hash", { passages });
  assert.deepEqual(state.snapshot()?.passages, passages);
  state.set(text, "file-hash");
  assert.equal(state.snapshot()?.passages, undefined);
  state.set({ kind: "region", page: 2, rect: [1, 2, 11, 12] }, "file-hash", {
    passages,
  });
  assert.equal(state.snapshot()?.passages, undefined);
});

test("a region keeps its image; no selection clears the state", () => {
  const state = new PdfSelectionState();
  const region = {
    kind: "region" as const,
    page: 1,
    rect: [1, 2, 11, 12] as [number, number, number, number],
  };
  state.set(region, "file-hash", { image: "data:image/png;base64,qq" });
  assert.equal(state.snapshot()?.image, "data:image/png;base64,qq");
  assert.equal(state.snapshot()?.sha256, "file-hash");
  state.set(undefined, "file-hash");
  assert.equal(state.snapshot(), undefined);
});

test("each pane gets its own temporary view id", () => {
  const first = createPdfViewId();
  assert.notEqual(first, createPdfViewId());
  assert.match(first, /^pdf:[0-9a-f-]{36}$/u);
});
