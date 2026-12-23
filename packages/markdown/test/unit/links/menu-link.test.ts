import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import type { EditorView } from "@codemirror/view";
import { menuLink } from "../../../src/plugins/links/menu-link";

test("the menu takes the link right-clicked, rendered or revealed, not a footnote or plain widget", () => {
  const { window } = new JSDOM(
    `<span data-href="Note#Head" data-wiki="true">w</span>
     <div data-note-source="other.md"><a href="https://example.com">e</a></div>
     <sup class="footnote-ref"><a href="#fn1">1</a></sup>
     <p>text</p>`,
  );
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Element");
  Object.assign(globalThis, { Element: window.Element });
  try {
    const on = (selector: string) =>
      menuLink(
        {} as EditorView,
        {
          target: window.document.querySelector(selector),
        } as unknown as MouseEvent,
      );
    assert.deepEqual(on("span"), { href: "Note#Head", wiki: true });
    assert.deepEqual(on("div a"), {
      href: "https://example.com",
      wiki: false,
      source: "other.md",
    });
    assert.equal(on("sup a"), undefined);
    assert.equal(on("p"), undefined);
  } finally {
    Object.defineProperty(
      globalThis,
      "Element",
      previous ?? { value: undefined },
    );
    window.close();
  }
});
