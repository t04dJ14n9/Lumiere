import test from "node:test";
import assert from "node:assert/strict";
import { planInsertion } from "../../src/note-insertion";

/** The note after the insertion; `|`, or `‸` beside tables, is the cursor. */
function insert(note: string, text = "> q\n"): string {
  const cursor = note.includes("‸") ? "‸" : "|";
  const head = note.indexOf(cursor);
  const source = note.replace(cursor, "");
  const { from, to, insert, caret } = planInsertion(source, head, text);
  const after = source.slice(0, from) + insert + source.slice(to);
  return `${after.slice(0, caret)}${cursor}${after.slice(caret)}`;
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

test("in a table, a fence or display math it goes after the whole block", () => {
  const table = "| a |\n|---|\n| 1 |\n| 2 |";
  assert.equal(
    insert("| a |\n|---|\n| 1‸ |\n| 2 |\n\nTwo"),
    `${table}\n\n> q\n‸\n\nTwo`,
  );
  assert.equal(insert("‸| a |\n|---|\n| 1 |\n| 2 |"), `${table}\n\n> q\n‸`);
  assert.equal(insert("```js\na‸\n\nb\n```"), "```js\na\n\nb\n```\n\n> q\n‸");
  assert.equal(
    insert("~~~~\n~~~\n‸\n~~~~\nx"),
    "~~~~\n~~~\n\n~~~~\n\n> q\n‸\n\nx",
  );
  assert.equal(insert("> ```\n> a‸\n> ```"), "> ```\n> a\n> ```\n\n> q\n‸");
  assert.equal(insert("$$\nx‸\n$$"), "$$\nx\n$$\n\n> q\n‸");
});

test("after a closed block, or beside a lone pipe, the cursor's line decides", () => {
  assert.equal(insert("```\na\n```\nb‸"), "```\na\n```\nb\n\n> q\n‸");
  assert.equal(insert("$$x$$\nb‸\nc"), "$$x$$\nb\n\n> q\n‸\n\nc");
  assert.equal(insert("a | b‸\nc"), "a | b\n\n> q\n‸\n\nc");
});

test("in a fence never closed it goes before the fence", () => {
  assert.equal(insert("One\n\n```\na‸"), "One\n\n> q\n‸\n\n```\na");
  assert.equal(insert("```\na‸"), "> q\n‸\n\n```\na");
});

test("a line that starts with inline math or inline code opens no block", () => {
  for (const line of ["$$a+b$$ is the sum.", "$$x$$.", "```x``` is inline."]) {
    assert.equal(insert(`${line}\n\nb‸`), `${line}\n\nb\n\n> q\n‸`);
    const math = `${line}\n\n$$\nc\n$$`;
    assert.equal(insert(`${math}\n\nb‸`), `${math}\n\nb\n\n> q\n‸`);
  }
});
