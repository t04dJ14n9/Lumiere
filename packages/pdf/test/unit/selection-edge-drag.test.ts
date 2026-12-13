import assert from "node:assert/strict";
import { test } from "node:test";
import { createEventHook } from "@embedpdf/core";
import * as edgeScroll from "../../src/shared/selection-edge-scroll";
import type { useSelectionEdgeScroll } from "../../src/webview/selection-edge-scroll";
import { SelectionFollower } from "../../src/webview/selection-follow";
import { fakeReact } from "./support/fake-react";
import { loadHook } from "./support/load-hook";

function edgeDrag() {
  const document = new EventTarget();
  const hooks = fakeReact();
  const started = createEventHook<{ pointerType: string }>();
  const changed = createEventHook<{ range: object | null }>();
  const interaction = {
    onGestureStarted: started.on,
    onGestureEnded: createEventHook().on,
    onGestureCancelled: createEventHook().on,
    onToolChanged: createEventHook().on,
  };
  const selection = { onChanged: changed.on };
  const frames = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  const module = loadHook(
    "selection-edge-scroll.ts",
    {
      react: hooks.react,
      "@embedpdf/plugin-interaction/contract/host": {
        InteractionToken: interaction,
      },
      "@embedpdf/plugin-selection/contract/host": { SelectionToken: selection },
      "@embedpdf/react/runtime": {
        useOptionalCapability: (token: unknown) => token,
      },
      "../shared/selection-edge-scroll": edgeScroll,
      "./selection-follow": { SelectionFollower },
      "./stage-capability": {
        useStageApi: () => ({
          getScrollMetrics: () => ({
            clientWidth: 800,
            clientHeight: 600,
            scrollHeight: 600,
            scrollTop: 0,
          }),
          canGoNext: () => true,
          canGoPrevious: () => false,
          getPageAt: () => null,
          listVisiblePages: () => [],
        }),
      },
      "./text-access": { useTextAccess: () => null },
    },
    {
      // One target, no propagation. Node's EventTarget doesn't remove a
      // capture listener with the boolean shorthand used by the browser.
      document: {
        addEventListener: (type: string, fn: EventListener) =>
          document.addEventListener(type, fn),
        removeEventListener: (type: string, fn: EventListener) =>
          document.removeEventListener(type, fn),
      },
      window: new EventTarget(),
      requestAnimationFrame: (fn: FrameRequestCallback) => {
        frames.set(++nextId, fn);
        return nextId;
      },
      cancelAnimationFrame: (id: number) => frames.delete(id),
    },
  );
  const turns: number[] = [];
  hooks.render(() =>
    (module.useSelectionEdgeScroll as typeof useSelectionEdgeScroll)({
      mode: "paged",
      direction: "vertical",
      stageElement: () =>
        ({
          getBoundingClientRect: () => ({
            left: 0,
            top: 0,
            width: 800,
            height: 600,
          }),
        }) as HTMLElement,
      step: (delta) => turns.push(delta),
    }),
  );
  const pointer = (type: string, y: number) =>
    document.dispatchEvent(
      Object.assign(new Event(type), {
        clientX: 400,
        clientY: y,
        buttons: 1,
        pointerId: 1,
      }),
    );
  const runFrame = (now: number) => {
    for (const [id, fn] of [...frames]) {
      frames.delete(id);
      fn(now);
    }
  };
  return { pointer, started, changed, runFrame, frames, turns };
}

test("clearing the selection while the button is down stops edge page turns", () => {
  const { pointer, started, changed, runFrame, frames, turns } = edgeDrag();
  pointer("pointerdown", 300);
  started.emit({ pointerType: "mouse" });
  pointer("pointermove", 595);
  changed.emit({ range: { start: 0, end: 4 } });
  runFrame(0);
  assert.equal(frames.size, 1, "the running drag is waiting to turn");
  changed.emit({ range: null }); // Escape with Find closed
  runFrame(500);
  pointer("pointermove", 599);
  assert.deepEqual(turns, []);
  assert.equal(frames.size, 0);
});

test("a finger starts no edge drag, so holding it at the edge does not turn the page", () => {
  const { pointer, started, changed, runFrame, frames, turns } = edgeDrag();
  pointer("pointerdown", 300);
  started.emit({ pointerType: "touch" });
  pointer("pointermove", 595);
  changed.emit({ range: { start: 0, end: 4 } });
  runFrame(0);
  runFrame(900);
  assert.equal(frames.size, 0);
  assert.deepEqual(turns, []);
});

test("leaving and re-entering the zone between frames restarts the hold", () => {
  const { pointer, started, changed, runFrame, turns } = edgeDrag();
  pointer("pointerdown", 300);
  started.emit({ pointerType: "mouse" });
  pointer("pointermove", 595);
  changed.emit({ range: { start: 0, end: 4 } });
  runFrame(0);
  runFrame(440);
  pointer("pointermove", 300);
  pointer("pointermove", 595);
  runFrame(450);
  assert.deepEqual(turns, []);
  runFrame(900);
  assert.deepEqual(turns, [1]);
});
