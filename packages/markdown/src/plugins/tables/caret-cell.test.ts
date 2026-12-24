import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { setFindMatch, setFindOpen } from "../../shared/note-find";
import { withFindBar } from "../../../test/unit/support/find-bar";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import type { TableController } from "./controller";
import {
  leavesCaretInTable,
  openCellToType,
  reopenRedrawnCell,
} from "./caret-cell";
import { activeTables } from "./state";

const doc = "one two\n\n| one | b |\n| --- | - |\n| two | d |";
const at = (text: string, from = 0) => doc.indexOf(text, from);
const cell = at("two", at("|"));

/** The find bar on `search` in the table, and what `spec` then does. */
function leaves(search: string, ...spec: TransactionSpec[]): boolean {
  const start = EditorState.create({ doc, selection: { anchor: at("|") } });
  return leavesCaretInTable(withFindBar(start, search).update(...spec));
}

test("closing the bar on a match in a table leaves the caret in the drawn table", () => {
  const close = {
    effects: setFindOpen.of(false),
    selection: { anchor: cell, head: cell + 3 },
  };
  assert.equal(leaves("two", close), true);
  // A caret clicked into the shown source, and Escape in the note.
  assert.equal(
    leaves(
      "two",
      { selection: { anchor: cell } },
      { effects: setFindOpen.of(false), sequential: true },
    ),
    true,
  );
});

test("the table was not source, still is, or the caret is outside it", () => {
  const close = setFindOpen.of(false);
  const inTable = { anchor: cell };
  assert.equal(leaves("zebra", { effects: close, selection: inTable }), false);
  assert.equal(leaves("two", { selection: inTable }), false);
  assert.equal(
    leaves("two", { effects: close, selection: { anchor: 0 } }),
    false,
  );
  const header = at("one", at("|"));
  assert.equal(
    leaves("two", {
      effects: setFindMatch.of({ from: header, to: header + 3 }),
      selection: inTable,
    }),
    false,
  );
});

/** A note with its caret at `head`, and how often a cell was asked to open. */
function noteAt(head: number) {
  const asked = { times: 0 };
  const body = {};
  const contentDOM = {};
  const view = {
    state: EditorState.create({ doc, selection: { anchor: head } }),
    contentDOM,
    dom: {
      ownerDocument: { activeElement: body, body },
      querySelectorAll: () => {
        asked.times++;
        return [];
      },
    },
  } as unknown as EditorView;
  return { view, asked, contentDOM };
}

test("a letter typed at a caret in a drawn table opens its cell, beside the table it does not", () => {
  const table = at("|");
  for (const [head, key, times] of [
    [cell, "a", 1],
    [cell, "ArrowLeft", 0],
    [table, "a", 0],
    [doc.length, "a", 0],
    [0, "a", 0],
  ] as const) {
    const { view, asked, contentDOM } = noteAt(head);
    const event = { key, target: contentDOM } as unknown as KeyboardEvent;
    assert.equal(openCellToType(event, view), false);
    assert.equal(asked.times, times, `${key} at ${head}`);
  }
});

test("a cell whose table left the page is opened again, once the keyboard is free", async () => {
  const reopened = async (isConnected: boolean, isFree = true) => {
    const { view, asked } = noteAt(cell);
    if (!isFree) {
      Object.assign(view.dom.ownerDocument, { activeElement: {} });
    }
    activeTables.set(view, {
      editor: { dom: { isConnected } },
    } as unknown as TableController);
    const state = EditorState.create({ extensions: reopenRedrawnCell });
    for (const listener of state.facet(EditorView.updateListener)) {
      listener({ view } as ViewUpdate);
    }
    await Promise.resolve();
    return asked.times;
  };
  assert.equal(await reopened(false), 1);
  assert.equal(await reopened(true), 0);
  assert.equal(await reopened(false, false), 0);
});
