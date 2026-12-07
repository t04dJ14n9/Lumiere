import assert from "node:assert/strict";
import test from "node:test";
import { EditorView, WidgetType } from "@codemirror/view";
import { withSheetWindow } from "../../support/sheet-window";
import { documentTree } from "../../../src/plugins/livePreview/api";
import {
  blockIndex,
  renderRevision,
} from "../../../src/plugins/livePreview/blocks";
import { updateBlockEstimate } from "../../../src/plugins/livePreview/block-estimate";
import { blockRenderers } from "../../../src/plugins/livePreview/registry";
import { blockDecorations } from "../../../src/plugins/livePreview/viewport-decorations";
import {
  PropertyWidget,
  refreshPropertySheets,
} from "../../../src/plugins/properties/widget";
import { PropertyEditing } from "../../../src/plugins/properties/editing";

test("a disclosure from another panel updates the offscreen sheet's stored height", () => {
  withSheetWindow(() => {
    const header = `---\n${Array.from({ length: 40 }, (_, i) => `key${i}: value`).join("\n")}\n---`;
    const doc = `${header}\n${"Body paragraph.\n\n".repeat(500)}> Last block`;
    const editing = new PropertyEditing({
      view: (): EditorView => view,
      sheetChanged: () =>
        refreshPropertySheets(view, {
          updateBlockEstimate: (at, kind) =>
            updateBlockEstimate(view, at, kind),
        }),
      refresh: () => assert.fail("a host answer must not redraw all blocks"),
      action() {},
      setType() {},
      refuseOnInvalidYaml() {},
      show() {},
      focusTitle() {},
      pageHeading() {},
      signal: new AbortController().signal,
    });
    const context = {
      source: "current",
      copy() {},
      openMenu: () => () => {},
      propertyEditor: editing.editor("current"),
    };
    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [
        documentTree,
        blockIndex,
        renderRevision,
        blockDecorations((error) => {
          throw error;
        }),
        blockRenderers.of({
          kind: "properties",
          nodes: ["Frontmatter"],
          match: (node) => node.name === "Frontmatter",
          editing: "widget",
          widget: (block) => new PropertyWidget(block.source, context, false),
        }),
        blockRenderers.of({
          kind: "quote",
          nodes: ["Blockquote"],
          match: (node) => node.name === "Blockquote",
          editing: "widget",
          widget: () =>
            new (class extends WidgetType {
              toDOM() {
                return document.createElement("blockquote");
              }
            })(),
        }),
      ],
    });
    try {
      const height = () => view.lineBlockAt(0).height;
      const expanded = height();
      assert.ok(expanded > 1000);
      view.dispatch({
        selection: { anchor: doc.length },
        scrollIntoView: true,
      });
      const quote = view.contentDOM.querySelector("blockquote");
      assert.ok(quote);
      for (const collapsed of [true, false]) {
        assert.equal(view.contentDOM.querySelector(".hybrid-properties"), null);
        editing.receiveCollapsed(collapsed);
        const estimate = new PropertyWidget(header, context, false)
          .estimatedHeight;
        assert.equal(height(), estimate);
        assert.equal(view.contentDOM.querySelector("blockquote"), quote);
        assert.equal(view.state.field(renderRevision), 0);
        const state = view.state;
        editing.receiveCollapsed(collapsed);
        assert.equal(view.state, state, "the host echo dispatches nothing");
      }
    } finally {
      view.destroy();
    }
  });
});
