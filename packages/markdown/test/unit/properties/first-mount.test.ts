import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { EditorView } from "@codemirror/view";
import { withSheetWindow } from "../../support/sheet-window";
import { PropertyWidget } from "../../../src/plugins/properties/widget";
import type { PropertyEdit } from "../../../src/markdown/properties";

function firstMount(t: TestContext) {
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
  return { sheet, menu, edits };
}

test("the Properties heading opens its menu on the first mount", (t) => {
  withSheetWindow((window) => {
    const { sheet, menu } = firstMount(t);
    sheet
      .querySelector("[data-properties-heading]")!
      .dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true }));
    assert.equal(menu.mock.callCount(), 1);
  });
});

test("dragging a type icon on the first mount commits the new row order", (t) => {
  withSheetWindow((window) => {
    const { sheet, edits } = firstMount(t);
    // jsdom has no layout or pointer capture. Both rows start at y=0, so
    // dropping the first at y=40 places it below the second.
    const panel = sheet.querySelector<HTMLElement>(".properties")!;
    panel.setPointerCapture = () => {};
    panel.hasPointerCapture = () => false;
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
});
