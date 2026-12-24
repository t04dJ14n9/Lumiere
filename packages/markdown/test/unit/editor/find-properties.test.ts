import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { findExtension } from "../../../src/plugins/editor/find";
import {
  replaceAll,
  replaceNext,
  stepFind,
} from "../../../src/plugins/editor/find-commands";
import { propertyCaretGuard } from "../../../src/plugins/properties/caret-guard";
import {
  currentFindMatch,
  findPlace,
  setFindOpen,
  setFindQuery,
} from "../../../src/shared/note-find";

const note = "---\ntitle: alpha\n---\n\nalpha one\n";

/** The find bar open on `alpha` in a note whose Properties guard the caret. */
function editor(replace = "Z") {
  const view = {
    state: EditorState.create({
      doc: note,
      selection: { anchor: note.length },
      extensions: [findExtension(), propertyCaretGuard(() => true)],
    }),
    dom: { querySelector: () => null },
    dispatch(spec: TransactionSpec) {
      this.state = this.state.update(spec).state;
    },
  };
  view.dispatch({
    effects: [
      setFindOpen.of(true),
      setFindQuery.of({ search: "alpha", replace, caseSensitive: false }),
    ],
  });
  return { view, commands: view as unknown as EditorView };
}

test("Replace and Replace all reach the matches in the Properties", () => {
  const one = editor();
  stepFind(one.commands, false);
  replaceNext(one.commands);
  assert.equal(one.view.state.doc.toString(), note.replace("alpha", "Z"));
  const every = editor();
  replaceAll(every.commands);
  assert.equal(every.view.state.doc.toString(), note.replaceAll("alpha", "Z"));
});

test("with the bar closed a step selects, and passes a match in the Properties", () => {
  const { view, commands } = editor();
  view.dispatch({ effects: setFindOpen.of(false) });
  const from = (reverse: boolean) => {
    stepFind(commands, reverse);
    return findPlace(view.state)?.from;
  };
  const inHeader = note.indexOf("alpha");
  const inBody = note.lastIndexOf("alpha");
  assert.deepEqual([true, true, true, false].map(from), [
    inBody,
    inHeader,
    inBody,
    inHeader,
  ]);
  // The selection cannot follow it into the header: it waits at the body.
  assert.equal(view.state.selection.main.from, note.indexOf("\n\n") + 1);
  assert.equal(currentFindMatch(view.state), null);
});
