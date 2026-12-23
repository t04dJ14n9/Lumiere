import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { insertFootnote } from "./edit";
import { prepareFootnotes } from "./preprocess";

test("rendered-block footnotes resolve definitions and inline numbering in the owning note", () => {
  const line = "Text [^n] and ^[inline].";
  const document = Text.of(["# Heading", line, "", "[^n]: named"]);
  const result = prepareFootnotes(line, document, 1, "nonce");
  assert.equal(
    result.displaySource,
    'Text <sup data-mw-footnote="fn-nonce-0"></sup> and <sup data-mw-footnote="fn-nonce-1"></sup>.',
  );
  assert.deepEqual(
    result.replacements.map(({ note }) => [note.text, note.number]),
    [
      ["named", 1],
      ["inline", 2],
    ],
  );
  assert.equal(
    result.replacements[1]!.note.from,
    document.line(2).from + line.indexOf("^["),
  );
});

test("footnote preprocessing leaves missing references intact and reuses repeated definitions", () => {
  const source = "[^missing] [^a] [^a]";
  const document = Text.of([source, "", "[^a]: definition"]);
  const result = prepareFootnotes(source, document, 0, "test");
  assert.ok(result.displaySource.startsWith("[^missing] "));
  assert.equal(result.replacements.length, 2);
  assert.equal(result.replacements[0]!.note, result.replacements[1]!.note);
  assert.deepEqual(
    result.replacements.map((item) => item.id),
    ["fn-test-0", "fn-test-1"],
  );
});

test("a reference directly after another is marked to follow it", () => {
  const line = "Claim[^a][^b] and later[^c].";
  const document = Text.of([line, "", "[^a]: one", "[^b]: two", "[^c]: three"]);
  const result = prepareFootnotes(line, document, 0, "nonce");
  assert.deepEqual(
    result.replacements.map(({ note, follows }) => [note.label, follows]),
    [
      ["a", false],
      ["b", true],
      ["c", false],
    ],
  );
});

test("an inline footnote in a table cell resolves at the cell's own offset", () => {
  for (const [row, cell] of [
    ["| ^[one] | B ^[two] |", "B ^[two]"],
    ["| ^[one] | a \\| b ^[two] |", "a \\| b ^[two]"],
  ] as const) {
    const document = Text.of(["| A | B |", "| - | - |", row]);
    const offset = document.line(3).from + row.indexOf(cell);
    const result = prepareFootnotes(
      cell.replace("\\|", "|"),
      document,
      { offset },
      "cell",
    );
    const [{ note }] = result.replacements as [(typeof result.replacements)[0]];
    assert.deepEqual([note.text, note.number], ["two", 2], row);
    assert.equal(note.from, document.toString().indexOf("^[two]"));
  }
});

test("a footnote defined inside a callout belongs to the note and is no reference itself", () => {
  const callout = [
    "> [!note]",
    "> claim[^1]",
    "> ",
    "> [^1]: source",
    ">     more",
  ];
  const document = Text.of([...callout, "", "after"]);
  const result = prepareFootnotes(callout.join("\n"), document, 0, "n");
  assert.equal(result.replacements.length, 1);
  const { note } = result.replacements[0]!;
  assert.equal(note.text, "source\nmore");
  assert.equal(note.marker, document.line(4).from + 2);
  assert.ok(result.displaySource.includes("\n> [^1]: source\n"));
  assert.equal(
    insertFootnote(EditorState.create({ doc: document })).label,
    "2",
  );
});

test("a table cell that starts with a reference and a colon is no definition", () => {
  const row = "| [^1]: see appendix | b |";
  const document = Text.of(["| ref | B |", "| - | - |", row, "", "[^1]: body"]);
  const offset = document.line(3).from + 2;
  const result = prepareFootnotes(
    "[^1]: see appendix",
    document,
    { offset },
    "cell",
  );
  assert.equal(
    result.displaySource,
    '<sup data-mw-footnote="fn-cell-0"></sup>: see appendix',
  );
});
