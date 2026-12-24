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

/** The event of `type` dispatched on `target`, as the widget is asked about it. */
function eventOn(target: Element, type: string): Event {
  const view = target.ownerDocument.defaultView!;
  const Kind = /^(mouse|drop|drag)/u.test(type) ? view.MouseEvent : view.Event;
  let seen: Event | undefined;
  target.addEventListener(type, (event) => (seen = event), { once: true });
  target.dispatchEvent(new Kind(type, { bubbles: true }));
  return seen!;
}

test("what happens on a field or control of rendered content is not the note's", () => {
  withDom(
    `<span class="md-inline-render"><input><textarea></textarea><a href="x">link</a></span>`,
    (window) => {
      const widget = new MarkdownInline("<input>", {} as RenderService);
      const document = window.document;
      for (const type of ["cut", "copy", "paste", "beforeinput", "drop"]) {
        for (const field of ["input", "textarea"]) {
          assert.equal(
            widget.ignoreEvent(eventOn(document.querySelector(field)!, type)),
            true,
            `${type} on ${field}`,
          );
        }
      }
      const link = document.querySelector("a")!;
      for (const key of ["Enter", "Backspace", "Tab"]) {
        assert.equal(
          widget.ignoreEvent(keyOn(link, "keydown", key)),
          true,
          key,
        );
      }
      // The mouse on a link stays shared: a Shift-click extends the selection.
      assert.equal(widget.ignoreEvent(eventOn(link, "mousedown")), false);
      assert.equal(
        widget.ignoreEvent(
          eventOn(document.querySelector("input")!, "mousedown"),
        ),
        true,
      );
    },
  );
});
