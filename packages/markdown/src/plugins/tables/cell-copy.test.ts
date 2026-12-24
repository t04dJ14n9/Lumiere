import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { withSheetWindow } from "../../../test/support/sheet-window";
import { pasteCellLine } from "./cell-copy";
import { CellEditor } from "./cell-editor";
import { CellPaste } from "./cell-paste";
import type { TableEnvironment } from "./environment";
import type { TableGrid } from "./grid";
import type { CellProjection } from "./projection";
import type { TableSelection } from "./selection";

/** A real cell editor over `text`, with nothing of the table around it. */
function openCell(text: string, caret: number) {
  const environment = {
    language: [],
    selection: [],
    cellHtml: (markdown: string) => `<em>${markdown}</em>`,
    inputGroups: () => ({ extension: [], attach() {}, dispose() {} }),
  } as unknown as TableEnvironment;
  return new CellEditor({
    parent: document.body,
    cell: { text, from: 0, to: text.length, rawFrom: 0, rawTo: text.length },
    position: { row: 1, column: 0 },
    selection: caret,
    environment,
    vim: false,
    outer: {
      state: EditorState.create(),
      dom: document.body,
    } as unknown as EditorView,
    change() {},
    caret() {},
    selected() {},
    action: () => false,
    move: () => false,
    arrow: () => false,
    word: () => false,
    documentLine: () => false,
    noteMotion: () => false,
    paste: () => false,
  });
}

test("an open cell's Cut takes the caret's line, as it reads, with its HTML", () => {
  withSheetWindow((window) => {
    const cell = openCell("a\\|b<br>two", 1);
    const data = new Map<string, string>();
    const event = Object.assign(
      new window.Event("cut", { bubbles: true, cancelable: true }),
      {
        clipboardData: {
          clearData: () => data.clear(),
          setData: (type: string, value: string) => data.set(type, value),
        },
      },
    );
    cell.view.contentDOM.dispatchEvent(event);
    assert.deepEqual(Object.fromEntries(data), {
      "text/plain": "a|b",
      "text/markdown": "a|b",
      "text/html": "<!-- vscodian --><em>a|b</em>",
      "vscodian/line": "true",
    });
    assert.equal(cell.view.state.doc.toString(), "two");
    cell.destroy();
  });
});

/** A paste event carrying `text`, marked as a copied line or not. */
function pasteEvent(Event: typeof window.Event, text: string) {
  const data = new Map([
    ["text/plain", text],
    ["vscodian/line", "true"],
  ]);
  return Object.assign(
    new Event("paste", { bubbles: true, cancelable: true }),
    {
      clipboardData: {
        types: [...data.keys()],
        getData: (type: string) => data.get(type) ?? "",
      },
    },
  );
}

test("a line copied with a caret pastes into a cell as a line above the caret's", () => {
  withSheetWindow((window) => {
    const cell = openCell("one<br>old", 8);
    const pasting = new CellPaste(
      { outer: { state: EditorState.create() } } as unknown as TableGrid,
      { inner: cell.view, active: { row: 1, column: 0 } } as CellProjection,
      {} as TableSelection,
      {},
    );
    const event = pasteEvent(window.Event, "a|b");
    Object.defineProperty(event, "target", { value: cell.view.contentDOM });
    assert.equal(pasting.paste(event as unknown as ClipboardEvent), true);
    assert.equal(cell.view.state.doc.toString(), "one<br>a\\|b<br>old");
    assert.equal(
      cell.view.state.selection.main.head,
      "one<br>a\\|b<br>o".length,
    );
    cell.destroy();
  });
});

test("a line copied from a cell pastes into the note as a line", () => {
  withSheetWindow((window) => {
    const note = new EditorView({
      parent: document.body,
      doc: "first\nafter",
      selection: { anchor: 9 },
      extensions: pasteCellLine,
    });
    note.contentDOM.dispatchEvent(pasteEvent(window.Event, "two"));
    assert.equal(note.state.doc.toString(), "first\ntwo\nafter");
    assert.equal(note.state.selection.main.head, 13);
    note.destroy();
  });
});
