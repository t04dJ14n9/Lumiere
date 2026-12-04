import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { EditorView } from "@codemirror/view";
import { JSDOM } from "jsdom";
import { PropertyWidget } from "../../../src/plugins/properties/widget";
import type { PropertyEdit } from "../../../src/markdown/properties";

function firstMount(t: TestContext) {
  const { window } = new JSDOM("", { pretendToBeVisual: true });
  const globals = [
    "window",
    "document",
    "Element",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "AbortController",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ] as const;
  for (const name of globals) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: window[name],
    });
    t.after(() => {
      if (previous) {
        Object.defineProperty(globalThis, name, previous);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    });
  }
  t.after(() => window.close());
  const scroller = document.createElement("div");
  scroller.className = "cm-scroller";
  document.body.append(scroller);
  const edits: PropertyEdit[] = [];
  const menu = t.mock.fn(() => () => {});
  const widget = new PropertyWidget(
    "---\nrating: 3\nstatus: open\n---",
    {
      source: "current",
      copy() {},
      openMenu: menu,
      propertyEditor: {
        source: "current",
        set: () => true,
        setType() {},
        edit: (_header, operation) => {
          edits.push(operation);
          return true;
        },
      },
    },
    false,
  );
  // CodeMirror asks for the widget's DOM before putting it in the scroller.
  const sheet = widget.toDOM({
    scrollDOM: scroller,
    requestMeasure() {},
  } as unknown as EditorView);
  scroller.append(sheet);
  t.after(() => widget.destroy(sheet));
  return { window, sheet, menu, edits };
}

test("the Properties heading opens its menu on the first mount", (t) => {
  const { window, sheet, menu } = firstMount(t);
  sheet
    .querySelector("[data-properties-heading]")!
    .dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
  assert.equal(menu.mock.callCount(), 1);
});

test("dragging a type icon on the first mount commits the new row order", (t) => {
  const { window, sheet, edits } = firstMount(t);
  // jsdom has no layout or pointer capture. Both rows start at y=0, so
  // dropping the first at y=40 places it below the second.
  const panel = sheet.querySelector<HTMLElement>(".properties")!;
  panel.setPointerCapture = () => {};
  panel.hasPointerCapture = () => false;
  const previous = Object.getOwnPropertyDescriptor(
    globalThis,
    "ResizeObserver",
  );
  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: class {
      observe() {}
      disconnect() {}
    },
  });
  t.after(() => {
    if (previous) {
      Object.defineProperty(globalThis, "ResizeObserver", previous);
    } else {
      Reflect.deleteProperty(globalThis, "ResizeObserver");
    }
  });
  const pointer = (type: string, y: number) =>
    new window.PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerId: 1,
      clientY: y,
    });
  sheet
    .querySelector("button[data-property-type]")!
    .dispatchEvent(pointer("pointerdown", 0));
  window.dispatchEvent(pointer("pointermove", 40));
  window.dispatchEvent(pointer("pointerup", 40));
  assert.deepEqual(edits, [{ type: "order", keys: ["status", "rating"] }]);
});
