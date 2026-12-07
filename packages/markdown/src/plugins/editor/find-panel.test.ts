import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import { SearchQuery, search, setSearchQuery } from "@codemirror/search";
import { JSDOM } from "jsdom";
import { FindPanel } from "./find-panel";

let dom: JSDOM | undefined;
let previous: PropertyDescriptor | undefined;

before(() => {
  dom = new JSDOM("");
  previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: dom.window.document,
  });
});

after(() => {
  dom?.window.close();
  if (previous) {
    Object.defineProperty(globalThis, "document", previous);
  } else {
    Reflect.deleteProperty(globalThis, "document");
  }
});

/** A find panel over a note of `a`s, searching for `a`, on a fake view. */
function panelOver(doc: string) {
  let state = EditorState.create({ doc, extensions: [search()] }).update({
    effects: setSearchQuery.of(new SearchQuery({ search: "a" })),
  }).state;
  const view = {
    get state() {
      return state;
    },
    dom: { addEventListener() {} },
  } as unknown as EditorView;
  const panel = new FindPanel(view);
  return {
    label: () => panel.dom.querySelector(".mw-find-count")!.textContent,
    type(text: string) {
      state = state.update({
        changes: { from: state.doc.length, insert: text },
      }).state;
      panel.update({
        docChanged: true,
        selectionSet: false,
        transactions: [],
        state,
      } as unknown as ViewUpdate);
    },
    destroy: () => panel.destroy(),
  };
}

test("typing in the note counts the matches again once the typing pauses", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const note = panelOver("a");
  const first = note.label();
  note.type("a");
  t.mock.timers.tick(100);
  note.type("a");
  // 160 ms after the first keystroke: a throttle has counted by now, but the
  // second keystroke 100 ms in pushed the count back.
  t.mock.timers.tick(60);
  assert.equal(note.label(), first);
  t.mock.timers.tick(100);
  assert.notEqual(note.label(), first);
  assert.match(note.label()!, /3/);
  note.destroy();
});
