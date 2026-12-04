import test from "node:test";
import assert from "node:assert/strict";
import { CancelToken } from "../../shared/rpc/lifecycle";
import {
  announceInspector,
  paintedViewport,
  watchInspectors,
} from "./inspector-layout";

test("disposal releases an open inspector and stops listening", () => {
  const doc = new EventTarget() as Document;
  const changes: boolean[] = [];
  const stop = watchInspectors(doc, (open) => changes.push(open));
  announceInspector(doc, true);
  announceInspector(doc, false);
  announceInspector(doc, true);
  stop();
  announceInspector(doc, true);
  assert.deepEqual(changes, [true, false, true, false]);
});

test("viewport sampling waits for paint, even if rendering is busy; hiding the tab cancels it", async () => {
  let frame: (() => void) | undefined;
  const win = {
    innerWidth: 600,
    innerHeight: 450,
    requestAnimationFrame(callback: () => void) {
      frame = callback;
      return 1;
    },
    cancelAnimationFrame() {
      frame = undefined;
    },
  };
  const measure = (token: CancelToken) =>
    paintedViewport(win as unknown as Window, token);
  const viewport = measure(new CancelToken());
  frame?.();
  win.innerWidth = 900;
  frame?.();
  assert.deepEqual(await viewport, { width: 900, height: 450 });
  const token = new CancelToken();
  const cancelled = measure(token);
  frame?.();
  token.cancel();
  await assert.rejects(cancelled, /cancelled/);
  assert.equal(frame, undefined);
});
