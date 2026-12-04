import test from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { withDom } from "../../../test/support/jsdom-globals";
import { blockRenderers, prepareRenderedActions } from "./rendered-interaction";

test("existing reader events prepare actions only for the touched surface, never for a plain wheel", () => {
  withDom(
    '<main><section class="hybrid-block"><span class="image-embed"><button></button></span></section><p>text</p></main>',
    (window) => {
      const root = window.document.querySelector("main")!;
      const calls: Element[] = [];
      const state = EditorState.create({
        extensions: [
          blockRenderers.of({
            kind: "embed",
            match: () => false,
            editing: "widget",
            widget: () => {
              throw Error();
            },
            actions: {
              selector: ".image-embed",
              prepare: (target) => calls.push(target),
            },
          }),
        ],
      });
      const view = { state, contentDOM: root } as unknown as EditorView;
      for (const type of ["mousemove", "wheel", "focus"]) {
        root.addEventListener(
          type,
          (event) => prepareRenderedActions(view, event),
          true,
        );
      }
      const button = root.querySelector("button")!;
      root
        .querySelector("p")!
        .dispatchEvent(new window.MouseEvent("mousemove", { bubbles: true }));
      button.dispatchEvent(new window.WheelEvent("wheel", { bubbles: true }));
      assert.deepEqual(calls, []);
      button.dispatchEvent(
        new window.MouseEvent("mousemove", { bubbles: true }),
      );
      button.dispatchEvent(new window.FocusEvent("focus"));
      button.dispatchEvent(
        new window.WheelEvent("wheel", { bubbles: true, metaKey: true }),
      );
      assert.deepEqual(calls, Array(3).fill(button.parentElement));
    },
  );
});
