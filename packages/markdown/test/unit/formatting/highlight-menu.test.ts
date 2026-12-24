import assert from "node:assert/strict";
import test from "node:test";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { highlightColourItems } from "../../../src/plugins/formatting/highlight-menu";

function view(doc: string) {
  const fake = {
    state: EditorState.create({ doc }),
    dispatch(spec: TransactionSpec) {
      fake.state = fake.state.update(spec).state;
    },
  };
  return fake;
}

async function choose(doc: string, label: string): Promise<string> {
  const note = view(doc);
  const items = highlightColourItems(
    note as unknown as EditorView,
    doc.indexOf("==") + 2,
  );
  await items.find((item) => item.label === label)!.run!();
  return note.state.doc.toString();
}

test("a highlight's colour menu recolours it, or removes the colour", async () => {
  assert.equal(await choose("> - ==🔵文字==", "Red"), "> - ==🔴文字==");
  assert.equal(await choose("==🟦text==", "Green"), "==🟢text==");
  assert.equal(await choose("a ==🔵text== b", "Default"), "a ==text== b");
});

test("the menu checks the present colour, and leaves changed text alone", async () => {
  const note = view("==🔵text==");
  const items = highlightColourItems(note as unknown as EditorView, 2);
  assert.deepEqual(
    items.filter((item) => item.checked).map((item) => item.label),
    ["Blue"],
  );
  note.dispatch({ changes: { from: 0, insert: "new " } });
  await items[1]!.run!();
  assert.equal(note.state.doc.toString(), "new ==🔵text==");
});

test("choosing the checked colour is not an edit", async () => {
  // A square emoji shows as its colour, and stays the one written.
  for (const doc of ["==🔵text==", "==🟦text=="]) {
    const note = view(doc);
    const before = note.state;
    const items = highlightColourItems(note as unknown as EditorView, 2);
    await items.find((item) => item.checked)!.run!();
    assert.equal(note.state, before);
  }
});
