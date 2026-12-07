import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import { protocol } from "./protocol";
import { createEditing } from "./webview";

test("a command refused for invalid YAML reaches the host to be shown, not only the log", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { querySelector: () => null },
  });
  t.after(() => {
    if (previous) {
      Object.defineProperty(globalThis, "document", previous);
    } else {
      Reflect.deleteProperty(globalThis, "document");
    }
  });
  const sent: unknown[][] = [];
  const logged: unknown[] = [];
  const view = {
    state: EditorState.create({ doc: "---\ntitle: [unclosed\n---\nBody" }),
  } as unknown as EditorView;
  const ctx = {
    editor: { view },
    livePreview: {},
    logger: { warn: (message: unknown) => logged.push(message) },
    rpc: { notify: (...args: unknown[]) => sent.push(args) },
  } as unknown as Context;
  const editing = createEditing(ctx, new AbortController().signal, {
    show() {},
    pageHeading() {},
    refreshEmpty() {},
  });
  assert.equal(editing.addAlias(), true);
  assert.equal(editing.add(), true);
  assert.deepEqual(sent, [
    [protocol, "invalidYaml", { command: "addAlias" }],
    [protocol, "invalidYaml", { command: "addProperty" }],
  ]);
  assert.deepEqual(logged, []);
});
