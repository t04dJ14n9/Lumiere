import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { PropertyWidget } from "./widget";
import { PropertyPresentation } from "./presentation";
import type { LivePreview } from "../livePreview/api";

test("showing an already-visible sheet keeps its widget and unnamed draft rows", () => {
  let installed = 0;
  let removed = 0;
  const preview = {
    block: () => {
      installed++;
      return () => {
        removed++;
      };
    },
  } as unknown as LivePreview;
  const presentation = new PropertyPresentation(
    preview,
    { source: "current", copy: () => {}, openMenu: () => () => {} },
    "visible",
  );
  presentation.install();
  presentation.configure("visible");
  assert.equal(installed, 1);
  assert.equal(removed, 0);
  presentation.configure("hidden");
  assert.equal(installed, 2);
  assert.equal(removed, 1);
  presentation.dispose();
  assert.equal(removed, 2);
});

test("the pending sheet survives a body edit without joining the note, and closes when YAML appears", (t) => {
  let removed = false;
  const dom = {
    classList: { add() {} },
    remove() {
      removed = true;
    },
  } as unknown as HTMLElement;
  t.mock.method(PropertyWidget.prototype, "toDOM", () => dom);
  t.mock.method(PropertyWidget.prototype, "destroy", () => {});
  const presentation = new PropertyPresentation(
    { block: () => () => {} } as unknown as LivePreview,
    { source: "current", copy: () => {}, openMenu: () => () => {} },
    "visible",
  );
  const view = {
    state: EditorState.create({ doc: "Body" }),
    scrollDOM: { before() {} },
  };
  presentation.show(view as unknown as EditorView);
  view.state = view.state.update({
    changes: { from: 4, insert: " text" },
  }).state;
  const joined = t.mock.method(view.state.doc, "toString");
  presentation.reconcileEmpty();
  assert.equal(joined.mock.callCount(), 0);
  assert.equal(removed, false);
  view.state = view.state.update({
    changes: { from: 0, insert: "\uFEFF---\nkey: value\n...\n" },
  }).state;
  presentation.reconcileEmpty();
  assert.equal(removed, true);
});
