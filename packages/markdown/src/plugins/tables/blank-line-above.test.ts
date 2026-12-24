import test from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { keepBlankLineAboveTables } from "./blank-line-above";

const table = "| a |\n| - |\n| 1 |";
const note = `para\n\n${table}`;
const blank = "para\n".length;

function edit(
  doc: string,
  change: { from: number; to?: number; insert?: string },
  userEvent: string,
  { caret = change.to ?? change.from, applies = true } = {},
) {
  const state = EditorState.create({
    doc,
    selection: { anchor: caret },
    extensions: [
      markdown({ base: markdownLanguage }),
      keepBlankLineAboveTables(() => applies),
    ],
  });
  // On a busy machine the first parse can stop at its time limit.
  ensureSyntaxTree(state, doc.length, 1e9);
  const next = state.update({
    changes: change,
    selection: { anchor: change.from + (change.insert?.length ?? 0) },
    userEvent,
  }).state;
  return [next.doc.toString(), next.selection.main.head];
}

test("typing on the blank line above a table keeps a blank line after the text", () => {
  for (const [insert, event] of [
    ["x", "input.type"],
    ["中文", "input.paste"],
  ] as const) {
    assert.deepEqual(edit(note, { from: blank, insert }, event), [
      `para\n${insert}\n\n${table}`,
      blank + insert.length,
    ]);
  }
});

test("Backspace only moves up and Delete does nothing where the text would touch the table", () => {
  const removal = { from: blank - 1, to: blank };
  assert.deepEqual(edit(note, removal, "delete.backward"), [note, blank - 1]);
  assert.deepEqual(
    edit(note, removal, "delete.forward", { caret: blank - 1 }),
    [note, blank - 1],
  );
  const list = `- item\n\n  | a |\n  | - |`;
  assert.equal(edit(list, { from: 6, to: 7 }, "delete.backward")[0], list);
});

test("every other edit is left as it was made", () => {
  const removal = { from: blank - 1, to: blank };
  const gone = `para\n${table}`;
  for (const event of ["undo", "redo", "input.type.compose"]) {
    assert.equal(edit(note, removal, event)[0], gone, event);
  }
  assert.equal(
    edit(note, removal, "delete.backward", { applies: false })[0],
    gone,
  );
  // Two blank lines: one still separates the table.
  assert.equal(edit(`para\n\n\n${table}`, removal, "delete.backward")[0], note);
  // No table below, or one inside a quote, which is edited as text.
  for (const below of ["text", "> | a |\n> | - |"]) {
    assert.equal(
      edit(`para\n\n${below}`, removal, "delete.backward")[0],
      `para\n${below}`,
    );
  }
});

test("each caret of a multiple selection is kept apart from its table", () => {
  const doc = `${note}\n\n${note}`;
  const second = doc.lastIndexOf("para\n") + 5;
  const state = EditorState.create({
    doc,
    selection: EditorSelection.create([
      EditorSelection.cursor(blank),
      EditorSelection.cursor(second),
    ]),
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      markdown({ base: markdownLanguage }),
      keepBlankLineAboveTables(() => true),
    ],
  });
  ensureSyntaxTree(state, doc.length, 1e9);
  const typed = state.update(state.replaceSelection("x"), {
    userEvent: "input.type",
  }).state;
  assert.equal(
    typed.doc.toString(),
    `para\nx\n\n${table}\n\npara\nx\n\n${table}`,
  );
});
