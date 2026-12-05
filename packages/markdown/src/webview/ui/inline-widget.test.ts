import test from "node:test";
import assert from "node:assert/strict";
import { withDom } from "../../../test/support/jsdom-globals";
import type { RenderService } from "../../plugins/render/api";
import { MarkdownInline } from "./inline-widget";

/** The event a key pressed on `target` dispatches, as the widget is asked about it. */
function keyOn(target: Element, type: string, key: string): Event {
  const view = target.ownerDocument.defaultView!;
  let seen: Event | undefined;
  target.addEventListener(type, (event) => (seen = event), { once: true });
  target.dispatchEvent(new view.KeyboardEvent(type, { key, bubbles: true }));
  return seen!;
}

test("a key pressed on a button in rendered inline content is the button's, not the note's", () => {
  withDom(
    `<span class="md-inline-render"><span class="image-embed"><img><span class="embed-actions"><button data-zoom="in">+</button><button class="inspect-image"></button></span></span></span>`,
    (window) => {
      const widget = new MarkdownInline(
        "![[a.png]]",
        {} as RenderService,
        "none",
      );
      const document = window.document;
      for (const button of document.querySelectorAll("button")) {
        for (const key of ["Enter", "Tab", " "]) {
          assert.equal(widget.ignoreEvent(keyOn(button, "keydown", key)), true);
        }
      }
      // A key on the content itself (no control) is still the editor's.
      const plain = new MarkdownInline("$x$", {} as RenderService);
      assert.equal(
        plain.ignoreEvent(
          keyOn(document.querySelector("img")!, "keydown", "Enter"),
        ),
        false,
      );
    },
  );
});
