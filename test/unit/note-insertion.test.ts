import test from "node:test";
import assert from "node:assert/strict";
import { planInsertion } from "../../src/note-insertion";

/** The note after the insertion, with `|` where the cursor lands. */
function insert(note: string, text = "> q\n"): string {
  const head = note.indexOf("|");
  const source = note.replace("|", "");
  const { from, to, insert, caret } = planInsertion(source, head, text);
  const after = source.slice(0, from) + insert + source.slice(to);
  return `${after.slice(0, caret)}|${after.slice(caret)}`;
}

test("on a line with text the quote is a paragraph of its own after it", () => {
  assert.equal(insert("Some| words"), "Some words\n\n> q\n|");
  assert.equal(insert("One|\nTwo"), "One\n\n> q\n|\n\nTwo");
  assert.equal(insert("One|\n\nTwo"), "One\n\n> q\n|\n\nTwo");
});

test("on an empty line it goes there, apart from the text around it", () => {
  assert.equal(insert("|"), "> q\n|");
  assert.equal(insert("One\n\n|"), "One\n\n> q\n|");
  assert.equal(insert("One\n|"), "One\n\n> q\n|");
  assert.equal(insert("  |  \n\nTwo"), "> q\n|\n\nTwo");
  assert.equal(insert("One\n\n|\nTwo"), "One\n\n> q\n|\n\nTwo");
});

test("a callout leaves the cursor on its comment line", () => {
  const callout = "> [!PDF|] link\n> > q\n> \n> ";
  assert.equal(insert("One|", callout), `One\n\n${callout}|`);
  assert.equal(insert("|\nTwo", callout), `${callout}|\n\nTwo`);
});

test("it never writes into the properties at the top", () => {
  const note = "---\ntags: [a]\n---\nBody";
  assert.equal(insert(`|${note}`), "---\ntags: [a]\n---\n\n> q\n|\n\nBody");
  assert.equal(
    insert("---\nta|gs: [a]\n---\n"),
    "---\ntags: [a]\n---\n\n> q\n|\n",
  );
});
