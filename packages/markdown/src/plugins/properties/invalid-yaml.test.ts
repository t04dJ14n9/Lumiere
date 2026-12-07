import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { Context } from "@workshop/core";
import { protocol } from "./protocol";
import { createEditing } from "./webview";

/** The properties editing of a note, with what it sent to the host and showed. */
function editingOf(t: TestContext, doc: string) {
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
  const shown: string[] = [];
  const state = EditorState.create({ doc });
  const view = {
    state,
    dispatch: () => shown.push("dispatched"),
  } as unknown as EditorView;
  const ctx = {
    editor: { view },
    livePreview: {},
    logger: { warn: (message: unknown) => logged.push(message) },
    rpc: { notify: (...args: unknown[]) => sent.push(args) },
  } as unknown as Context;
  const editing = createEditing(ctx, new AbortController().signal, {
    show: () => shown.push("sheet"),
    pageHeading() {},
    refreshEmpty() {},
  });
  return { editing, sent, logged, shown };
}

test("a command refused for invalid YAML reaches the host to be shown, not only the log", (t) => {
  const { editing, sent, logged } = editingOf(
    t,
    "---\ntitle: [unclosed\n---\nBody",
  );
  assert.equal(editing.addAlias(), true);
  assert.equal(editing.add(), true);
  assert.deepEqual(sent, [
    [protocol, "invalidYaml", { command: "addAlias" }],
    [protocol, "invalidYaml", { command: "addProperty" }],
  ]);
  assert.deepEqual(logged, []);
});

test("Add property on a note whose first line is an unclosed --- says nothing about YAML", (t) => {
  // Since the dialect reads that line as a rule, there is no invalid YAML to
  // fix; the data layer adds no second header over it, so nothing happens.
  for (const doc of ["---\nBody", "\uFEFF---\ntitle: x\nBody"]) {
    const { editing, sent, shown } = editingOf(t, doc);
    assert.equal(editing.add(), true, JSON.stringify(doc));
    assert.deepEqual(sent, [], JSON.stringify(doc));
    assert.deepEqual(shown, [], JSON.stringify(doc));
  }
});
