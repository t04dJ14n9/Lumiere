import assert from "node:assert/strict";
import test from "node:test";
import { collab } from "@codemirror/collab";
import { EditorState } from "@codemirror/state";
import type { Context } from "@workshop/core";
import type { EditorService } from "./api";
import { registerJumpRecorder } from "./jump-webview";
import type { createViewState } from "./view-state";

test("the jump recorder hears wheel and touch input passively", () => {
  const listened: { type: string; passive: boolean | undefined }[] = [];
  const view = {
    dom: {
      addEventListener(
        type: string,
        _listener: unknown,
        options?: AddEventListenerOptions,
      ) {
        listened.push({ type, passive: options?.passive });
      },
    },
  };
  const ctx = {
    effect(setup: () => unknown) {
      setup();
      return () => {};
    },
    rpc: { handle: () => () => {} },
  } as unknown as Context;
  const editor = {
    view,
    extend: () => () => {},
    onNavigate: () => () => {},
  } as unknown as EditorService;
  registerJumpRecorder(
    ctx,
    editor,
    {} as unknown as ReturnType<typeof createViewState>,
  );
  for (const type of ["wheel", "touchstart"]) {
    const found = listened.find((entry) => entry.type === type);
    assert.ok(found, `listens to ${type}`);
    assert.equal(found.passive, true, `${type} must not block scrolling`);
  }
});

test("Go Back restores as a jump, so the source shows at the caret it places", async () => {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const restored: unknown[] = [];
  const view = {
    state: EditorState.create({ extensions: collab() }),
    dom: { addEventListener() {} },
    scrollDOM: { addEventListener() {}, removeEventListener() {} },
    focus() {},
    requestMeasure: (request: { write(): void }) => {
      queueMicrotask(() => request.write());
    },
  };
  registerJumpRecorder(
    {
      effect: (setup: () => unknown) => setup(),
      rpc: {
        handle: (
          _protocol: unknown,
          name: string,
          handler: (...args: unknown[]) => unknown,
        ) => {
          handlers.set(name, handler);
          return () => {};
        },
      },
      emit() {},
    } as unknown as Context,
    {
      view,
      extend: () => () => {},
      onNavigate: () => () => {},
    } as unknown as EditorService,
    {
      restoreViewState: (...args: unknown[]) => restored.push(args[2]),
    } as unknown as ReturnType<typeof createViewState>,
  );
  const stamp = handlers.get("navigationState")!() as object;
  const anchor = {
    selection: { anchor: 0, head: 0 },
    scroll: { from: 0, offset: 0, left: 0, top: 0 },
  };
  const applied = await handlers.get("restore")!(
    { ...stamp, version: 0, anchor },
    { cancelled: false },
  );
  assert.equal(applied, true);
  assert.deepEqual(restored, [{ isJump: true }]);
});
