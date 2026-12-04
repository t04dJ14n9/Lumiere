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

test("the final page's failed text load does not keep a held drag awake", async () => {
  const held = right({ x: 786, y: 34 });
  const finalPage = { ...ref, objectNumber: 2 };
  const finalStage = {
    ...stage,
    getPageAt: (point: Point) => ({
      ...stage.getPageAt(point)!,
      ref: finalPage,
    }),
  };
  let loads = 0;
  let finalPageReady = false;
  const moves: number[] = [];
  const follower = new SelectionFollower({
    access: () => ({
      layoutOf: async (page) => {
        if (page.objectNumber === finalPage.objectNumber) {
          throw new Error("no layout");
        }
        return layout;
      },
    }),
    text: {
      isLoaded: (page) =>
        page.objectNumber === ref.objectNumber || finalPageReady,
      isOverText: () => true,
      // The selection SDK resolves even when it could not read the geometry.
      ensureLoaded: async () => {
        loads++;
      },
      extendTo: () => assert.fail("not in a margin"),
    },
    interaction: {
      dispatchPointer: (move) => {
        moves.push(move.page!.ref.objectNumber);
      },
    },
  });
  follower.follow(stage, held);
  await setImmediate();
  follower.follow(stage, held);
  follower.follow(finalStage, held);
  await setImmediate();
  let waiting = true;
  for (let frame = 0; frame < 60; frame++) {
    waiting = follower.follow(finalStage, held);
    await setImmediate();
  }
  assert.equal(loads, 1);
  assert.equal(waiting, false);
  assert.deepEqual(moves, []);
  // If the SDK loads the page independently, the drag can use it again.
  finalPageReady = true;
  assert.equal(follower.follow(finalStage, held), false);
  assert.deepEqual(moves, [2]);
});
