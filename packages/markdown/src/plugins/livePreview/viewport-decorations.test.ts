import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { WidgetType } from "@codemirror/view";
import { blockIndex, renderRevision } from "./blocks";
import { blockDecorations } from "./viewport-decorations";
import { documentTree, replaceDocumentTree } from "./document-tree";
import { parseMarkdown } from "../../markdown/dialect";
import { blockRenderers } from "./registry";
import type { RenderBlock } from "./api";

class LiveWidget extends WidgetType {
  constructor(readonly block: RenderBlock) {
    super();
  }
  override eq(other: LiveWidget): boolean {
    return other.block.source === this.block.source;
  }
  toDOM(): HTMLElement {
    return document.createElement("div");
  }
}

test("block decorations reuse GuardedWidget instances across tree completion", () => {
  const blockSource = "| a | b |\n| - | - |\n| 1 | 2 |";
  const doc =
    "intro\n\n" +
    Array.from({ length: 120 }, () => blockSource).join("\n\n") +
    "\n\nend";
  const decorations = blockDecorations(() => {});
  let state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [
      documentTree,
      renderRevision,
      blockIndex,
      decorations,
      blockRenderers.of({
        kind: "Table",
        editing: "widget",
        match: (node) => node.name === "Table",
        widget: (block) => new LiveWidget(block),
      }),
    ],
  });
  const beforeWidgets: unknown[] = [];
  state.field(decorations).between(0, doc.length, (_f, _t, dec) => {
    beforeWidgets.push(dec.spec.widget);
  });
  assert.ok(beforeWidgets.length > 0);

  state = state.update({
    effects: replaceDocumentTree.of(parseMarkdown(state.doc)),
  }).state;

  const afterWidgets: unknown[] = [];
  state.field(decorations).between(0, doc.length, (_f, _t, dec) => {
    afterWidgets.push(dec.spec.widget);
  });
  assert.equal(afterWidgets.length, beforeWidgets.length);
  for (let i = 0; i < beforeWidgets.length; i++) {
    assert.equal(afterWidgets[i], beforeWidgets[i]);
  }
});
