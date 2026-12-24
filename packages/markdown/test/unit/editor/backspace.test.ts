import test from "node:test";
import assert from "node:assert/strict";
import {
  EditorSelection,
  EditorState,
  type Transaction,
} from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import { defaultKeymap } from "@codemirror/commands";
import { indentationKeymap } from "../../../src/plugins/editor/indent-capture";
import { renumberOnEdit } from "../../../src/plugins/smartLists/renumber";

/** What the editor's own key bindings make of Backspace at each `|`. */
function backspace(text: string): string {
  const carets = [...text.matchAll(/\|/gu)].map((match, i) => match.index - i);
  let state = EditorState.create({
    doc: text.replaceAll("|", ""),
    selection: EditorSelection.create(
      carets.map((caret) => EditorSelection.cursor(caret)),
    ),
    extensions: [
      indentUnit.of("\t"),
      EditorState.tabSize.of(4),
      EditorState.allowMultipleSelections.of(true),
      renumberOnEdit,
    ],
  });
  const target = {
    get state() {
      return state;
    },
    dispatch: (tr: Transaction) => {
      state = tr.state;
    },
  };
  [...indentationKeymap, ...defaultKeymap].some(
    (binding) => binding.key === "Backspace" && binding.run!(target as never),
  );
  let result = state.doc.toString();
  for (const { head } of [...state.selection.ranges].reverse()) {
    result = result.slice(0, head) + "|" + result.slice(head);
  }
  return result;
}

test("Backspace after a marker removes one character, as in Obsidian", () => {
  for (const [before, after] of [
    ["- |b", "-|b"],
    ["* |b", "*|b"],
    ["+ |b", "+|b"],
    ["1. |b", "1.|b"],
    ["- [ ] |b", "- [ ]|b"],
    ["- [x] |b", "- [x]|b"],
    ["> |b", ">|b"],
    [">|b", "|b"],
    ["> > |b", "> >|b"],
    ["> - |b", "> -|b"],
    ["# |b", "#|b"],
    ["> ### |b", "> ###|b"],
    ["> [!note] |b", "> [!note]|b"],
    ["- a\n\t- |b", "- a\n\t-|b"],
    ["- a\n    - |b", "- a\n    -|b"],
    ["- |", "-|"],
    ["[^1]: |b", "[^1]:|b"],
    ["[a]: |url", "[a]:|url"],
    ["Title\n|===", "Title|==="],
    ["> |Title\n> ===", ">|Title\n> ==="],
  ] as const) {
    assert.equal(backspace(before), after, before);
  }
});

test("Backspace in leading white space removes one indent step", () => {
  for (const [before, after] of [
    ["      |x", "    |x"],
    ["- a\n\t|- b", "- a\n|- b"],
    ["\t  |b", "\t|b"],
    ["> \t|x", "> |x"],
  ] as const) {
    assert.equal(backspace(before), after, before);
  }
});

test("Backspace renumbers the list after the deletion", () => {
  for (const [before, after] of [
    // The unindented line is now part of the item above, so `3.` counts on.
    ["1. a\n2. |b\n3. c", "1. a\n2.|b\n2. c"],
    // The new first item takes the number the list started with.
    ["1. |b\n2. c", "1.|b\n1. c"],
    ["4. |b\n5. c\n6. d", "4.|b\n4. c\n5. d"],
    ["1. a\n|2. b\n3. c", "1. a|2. b\n2. c"],
    ["1. |a\n2. |b\n3. c", "1.|a\n2.|b\n1. c"],
  ] as const) {
    assert.equal(backspace(before), after, before);
  }
});
