import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { linkMenuKind, menuLink } from "../../../src/plugins/links/menu-link";
import { markdownLanguageSupport } from "../../../src/markdown/dialect";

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

test("an address written as text is a web or mail link in the source too", () => {
  const { window } = new JSDOM(`<div class="cm-line"><span>x</span></div>`);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Element");
  Object.assign(globalThis, { Element: window.Element });
  try {
    for (const [doc, href] of [
      ["see www.example.com", "https://www.example.com"],
      ["to foo@bar.com", "mailto:foo@bar.com"],
    ] as const) {
      // Source mode draws no link: the parser finds it under the pointer.
      const state = EditorState.create({
        doc,
        extensions: markdownLanguageSupport(),
      });
      const view = {
        state,
        contentDOM: window.document.body,
        posAtCoords: () => 8,
        coordsAtPos: () => ({ left: 0 }),
        defaultCharacterWidth: 8,
      } as unknown as EditorView;
      const found = menuLink(view, {
        target: window.document.querySelector("span"),
        clientX: 0,
        clientY: 0,
      } as unknown as MouseEvent)!;
      assert.equal(found.href, href);
      assert.equal(linkMenuKind(state, found), "external");
    }
  } finally {
    Object.defineProperty(
      globalThis,
      "Element",
      previous ?? { value: undefined },
    );
    window.close();
  }
});
