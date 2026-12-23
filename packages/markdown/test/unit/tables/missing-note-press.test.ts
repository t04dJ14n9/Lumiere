import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { TableSelection } from "../../../src/plugins/tables/selection";
import type { TableGrid } from "../../../src/plugins/tables/grid";
import type { CellProjection } from "../../../src/plugins/tables/projection";

test("a Mod-press on a missing note's link is the link's, not the cell's", (t) => {
  const dom = new JSDOM(
    '<table><tr><td><span data-href="Gone" data-missing-note="">Gone</span></td></tr></table>',
  );
  for (const name of ["Node", "Element", "AbortController"] as const) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: dom.window[name],
    });
    t.after(() => {
      if (saved) {
        Object.defineProperty(globalThis, name, saved);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    });
  }
  const link = dom.window.document.querySelector("span")!;
  let taken = 0;
  const grid = {
    root: dom.window.document.body,
    table: dom.window.document.querySelector("table"),
    outer: { state: { readOnly: false }, scrollDOM: dom.window.document.body },
    position: () => {
      taken++;
      return undefined;
    },
  };
  const selection = new TableSelection(
    grid as unknown as TableGrid,
    {} as CellProjection,
    { activate() {}, setHandle() {} },
    () => undefined,
  );
  const cellTakes = (modifiers: { ctrlKey?: true; metaKey?: true }) => {
    taken = 0;
    selection.pointerDown({
      target: link,
      button: 0,
      isPrimary: true,
      ...modifiers,
    } as unknown as PointerEvent);
    return taken > 0;
  };
  assert.equal(cellTakes({ ctrlKey: true }), false);
  assert.equal(cellTakes({ metaKey: true }), false);
  // A plain press still opens the cell, to reveal the embed's source.
  assert.equal(cellTakes({}), true);
});
