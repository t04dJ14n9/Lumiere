import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { withDom } from "../../../test/support/jsdom-globals";
import {
  moveWidgetOccurrences,
  widgetOccurrence,
} from "../../webview/ui/widget-occurrence";
import type { TableEnvironment } from "./environment";
import { enableTableRetention, TableWidget } from "./widget";

test("equal tables share untouched DOM, and only the mapped occurrence reclaims a touched table", () => {
  withDom("", () => {
    class Observer {
      observe() {}
      disconnect() {}
    }
    const observers = {
      ResizeObserver: globalThis.ResizeObserver,
      IntersectionObserver: globalThis.IntersectionObserver,
    };
    Object.assign(globalThis, {
      ResizeObserver: Observer,
      IntersectionObserver: Observer,
    });
    const environment = {
      renderContent() {},
      disposeContent() {},
    } as unknown as TableEnvironment;
    const dispose = enableTableRetention(environment);
    try {
      const source = "| ![[a.png]] |\n| --- |";
      const insert = source + "\n\n";
      let state = EditorState.create({ doc: insert + source });
      const view = {
        dom: document.body,
        contentDOM: document.body,
        scrollDOM: document.body,
        get state() {
          return state;
        },
      } as unknown as EditorView;
      const at = (from: number) =>
        new TableWidget(
          { kind: "Table", from, to: from + source.length, source },
          0,
          environment,
        );
      const first = at(0);
      const second = at(insert.length);
      const shell = first.toDOM(view);
      first.destroy(shell);
      assert.equal(second.toDOM(view), shell, "untouched twins share DOM");
      widgetOccurrence(view, shell, second.block.from, true);
      second.destroy(shell);
      assert.equal(second.toDOM(view), shell, "same occurrence");
      second.destroy(shell);

      const edit = state.update({
        changes: { from: second.block.from, insert },
      });
      state = edit.state;
      moveWidgetOccurrences(view, edit.changes);
      const fresh = second.toDOM(view);
      assert.notEqual(fresh, shell, "a new twin at the old position");
      second.destroy(fresh);
      const moved = at(insert.length * 2);
      assert.equal(
        moved.toDOM(view),
        shell,
        "original table at its new position",
      );
    } finally {
      dispose();
      Object.assign(globalThis, observers);
    }
  });
});
