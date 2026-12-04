import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { createTextLayout } from "@embedpdf/engine-core";
import {
  SelectionFollower,
  type Held,
} from "../../src/webview/selection-follow";
import type { StageApi } from "../../src/webview/stage-capability";

type Point = { x: number; y: number };
const ref = { kind: "objectNumber" as const, objectNumber: 1 };
const view = { width: 800, height: 600 };
const source = { pointerType: "mouse" } as PointerEvent;
const right = (pointer: Point): Held => ({
  pointer,
  view,
  source,
  direction: "horizontal",
  side: 1,
});

// Two lines at 2x zoom. Only the first reaches the viewer's right edge.
const layout = createTextLayout({
  runs: [
    { x: 390, y: 15 },
    { x: 75, y: 225 },
  ].map((point, start) => {
    const rect = { ...point, width: 4, height: 4 };
    return { start, rect, glyphs: [{ loose: rect }] };
  }),
});
const stage = {
  getPageAt: ({ x, y }: Point) => ({
    ref,
    point: { x: x / 2, y: y / 2 },
    scale: 2,
    zoom: 2,
  }),
  pageToViewport: (_page: unknown, { x, y }: Point) => ({ x: 2 * x, y: 2 * y }),
  getScrollMetrics: () => ({ scrollLeft: 0, scrollTop: 0 }),
} as unknown as StageApi;

test("in horizontal reading a glyph under the pointer wins over the page end", async () => {
  const word = { x: 786, y: 34 };
  // EmbedPDF has already extended the real drag onto the first line.
  let endpoint = stage.getPageAt(word)!.point;
  const text = {
    isLoaded: () => true,
    isOverText: (_page: unknown, point: Point) => layout.charAt(point) !== null,
    ensureLoaded: async () => {},
    extendTo: (_page: unknown, point: Point) => {
      endpoint = point;
    },
  };
  const follower = new SelectionFollower({
    interaction: {
      dispatchPointer: (move) => {
        endpoint = move.page!.point;
      },
    },
    access: () => ({ layoutOf: async () => layout }),
    text,
  });
  follower.follow(stage, right(word));
  await setImmediate();
  follower.follow(stage, right(word));
  assert.deepEqual(endpoint, { x: 393, y: 17 });

  // The same X in the blank margin still takes the drag to the last glyph.
  follower.follow(stage, right({ x: word.x, y: 550 }));
  assert.deepEqual(endpoint, { x: 78, y: 227 });
  follower.follow(stage, right(word));
  assert.deepEqual(endpoint, { x: 393, y: 17 });
});
