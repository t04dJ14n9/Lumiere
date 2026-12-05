import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { withSheetWindow } from "../../support/sheet-window";
import { linkClickHandlers } from "../../../src/plugins/links/clicks";
import { knownNotes, setKnownNotes } from "../../../src/plugins/links/api";
import { updatePropertyLinkStatus } from "../../../src/plugins/properties/link-status";
import { PropertyWidget } from "../../../src/plugins/properties/widget";
import type { PropertyContext } from "../../../src/plugins/properties/context";

function mountSheet(source: string, context: Partial<PropertyContext> = {}) {
  const root = document.body;
  const view = {
    dom: root,
    scrollDOM: root,
    requestMeasure() {},
  } as unknown as EditorView;
  const widget = new PropertyWidget(
    source,
    {
      source: "current",
      copy() {},
      openMenu: () => () => {},
      propertyEditor: { source: "current", set: () => true },
      ...context,
    },
    false,
  );
  const sheet = widget.toDOM(view);
  root.append(sheet);
  return { sheet, view };
}

test("plain clicks on text and pill labels follow Markdown destinations and leave drafts closed", () => {
  withSheetWindow((window) => {
    const pdf = `/.raw/captured/${"ab".repeat(32)}.pdf`;
    const raw = `[**PDF**](${pdf})`;
    let saved: unknown;
    const { sheet, view } = mountSheet(
      `---
source: "${raw}"
links:
  - '[plan](<../A B(1).md#Summary> "Read plan")'
  - '[section](#Heading)'
  - '[site](https://example.org/?a=1&b=2)'
  - '[[Local|Wiki]]'
---`,
      {
        propertyEditor: {
          source: "current",
          set: (_header, _key, value) => {
            saved = value;
            return true;
          },
        },
      },
    );
    const opened: [string, boolean][] = [];
    const handlers = linkClickHandlers(
      view,
      async (href, wiki) => {
        opened.push([href, wiki]);
        return true;
      },
      (error) => assert.fail(String(error)),
    );
    view.dom.addEventListener("click", handlers.click);
    view.dom.addEventListener("mousedown", handlers.mousedown, true);
    const links = [
      ...sheet.querySelectorAll<HTMLAnchorElement>(".metadata-link a"),
    ];
    assert.deepEqual(
      links.map((a) => a.textContent),
      ["PDF", "plan", "section", "site", "Wiki"],
    );
    assert.equal(
      sheet.querySelectorAll(".multi-select-pill-content .metadata-link a")
        .length,
      4,
    );
    for (const link of links) {
      const click = new window.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });
      const target = link.firstElementChild ?? link;
      target.dispatchEvent(
        new window.PointerEvent("pointerdown", { bubbles: true }),
      );
      target.dispatchEvent(
        new window.MouseEvent("mousedown", { bubbles: true }),
      );
      target.dispatchEvent(click);
      assert.ok(click.defaultPrevented);
    }
    assert.deepEqual(opened, [
      [pdf, false],
      ["../A%20B(1).md#Summary", false],
      ["#Heading", false],
      ["https://example.org/?a=1&b=2", false],
      ["Local", true],
    ]);
    assert.equal(sheet.querySelector("[data-property-chip-edit]"), null);
    const input = sheet.querySelector<HTMLElement>("[data-property-input]")!;
    assert.equal(input.hidden, true);
    const state = EditorState.create({ extensions: [knownNotes] });
    const known = (keys: string[]) =>
      state.update({ effects: setKnownNotes.of(new Set(keys)) }).state;
    updatePropertyLinkStatus(sheet, known([pdf.split("/").at(-1)!]));
    assert.deepEqual(
      links.map((a) => a.classList.contains("is-unresolved")),
      [false, true, false, false, true],
    );
    assert.ok(links[3]!.classList.contains("md-link-external"));
    updatePropertyLinkStatus(sheet, known(["a b(1)", "local"]));
    assert.equal(links[1]!.classList.contains("is-unresolved"), false);
    sheet.querySelector<HTMLButtonElement>("[data-property-edit]")!.click();
    assert.equal(document.activeElement, input);
    assert.equal(input.hidden, false);
    assert.equal(input.textContent, raw);
    input.textContent = "[Updated PDF](./other.pdf)";
    input.dispatchEvent(new window.Event("input"));
    input.blur();
    assert.equal(saved, "[Updated PDF](./other.pdf)");
    assert.equal(input.hidden, true);
    assert.equal(opened.length, 5);
  });
});

test("a Markdown link pill edits, copies and removes its original value", () => {
  withSheetWindow((window) => {
    const raw = "[Plan](../plan.md#Work)";
    let items: Parameters<PropertyContext["openMenu"]>[1] = [];
    let copied = "";
    let saved: unknown;
    const { sheet } = mountSheet(`---\nlinks: ["${raw}", plain]\n---`, {
      openMenu: (_owner, menu) => {
        items = menu;
        return () => {};
      },
      copy: (text) => {
        copied = text;
      },
      propertyEditor: {
        source: "current",
        set: (_header, _key, value) => {
          saved = value;
          return true;
        },
      },
    });
    const chip = sheet.querySelector<HTMLElement>("[data-property-chip]")!;
    chip.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
    items.find((item) => item.label === "Copy item")!.run!();
    assert.equal(copied, raw);
    const clipboard = new Map<string, string>();
    const copy = new window.Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copy, "clipboardData", {
      value: { setData: clipboard.set.bind(clipboard) },
    });
    chip.dispatchEvent(copy);
    assert.equal(clipboard.get("text/plain"), raw);
    sheet.querySelector<HTMLButtonElement>("[data-property-remove]")!.click();
    assert.deepEqual(saved, ["plain"]);
    const enter = () =>
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true });
    for (const edit of [
      () => items.find((item) => item.label === "Edit item")!.run!(),
      () => chip.dispatchEvent(enter()),
      () =>
        chip.dispatchEvent(
          new window.MouseEvent("dblclick", { bubbles: true }),
        ),
    ]) {
      edit();
      const input = sheet.querySelector<HTMLInputElement>(
        "[data-property-chip-edit]",
      )!;
      assert.equal(input.value, raw);
      input.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Escape" }),
      );
    }
    chip.dispatchEvent(enter());
    const input = sheet.querySelector<HTMLInputElement>(
      "[data-property-chip-edit]",
    )!;
    input.value = "[Revised](#New)";
    input.dispatchEvent(new window.Event("property-commit"));
    assert.deepEqual(saved, ["[Revised](#New)", "plain"]);
  });
});
