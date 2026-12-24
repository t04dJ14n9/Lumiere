import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { setFindMatch, setFindOpen } from "../../shared/note-find";
import { withFindBar } from "../../../test/unit/support/find-bar";
import { leavesCaretInTable } from "./find-exit";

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
