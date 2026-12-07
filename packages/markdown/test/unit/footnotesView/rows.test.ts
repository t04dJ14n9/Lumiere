import assert from "node:assert/strict";
import test from "node:test";
import { metadata } from "../../../src/markdown/metadata";
import {
  footnoteRows,
  linesAt,
  markerOf,
  rowLabel,
} from "../../../src/plugins/footnotesView/rows";

const rowsOf = (text: string) => footnoteRows(metadata(text).footnotes);

test("rows follow the footnotes' numbers, inline ones among them, and unreferenced definitions come last", () => {
  const rows = rowsOf(
    "a[^b] then ^[an inline note] then c[^a]\n\n[^z]: unused\n[^a]: A text\n[^b]: B text\n",
  );
  assert.deepEqual(
    rows.map((row) => [rowLabel(row), row.label]),
    [
      ["1. B text", "b"],
      ["2. an inline note", ""],
      ["3. A text", "a"],
      ["unused", "z"],
    ],
  );
  assert.equal(rows[3]!.number, undefined);
});

test("a row opens the definition, and an inline footnote its reference", () => {
  const text = "a[^n] and ^[inline]\n\n[^n]: body\n";
  const [named, inline] = rowsOf(text);
  assert.equal(named!.target, text.indexOf("[^n]:"));
  assert.equal(text.startsWith(markerOf(named!), named!.target), true);
  assert.equal(inline!.target, text.indexOf("^[inline]"));
  assert.equal(text.startsWith(markerOf(inline!), inline!.target), true);
  assert.deepEqual(inline!.references, [inline!.target]);
});

test("a row shows the first line of a multiline footnote, clipped", () => {
  const long = "x".repeat(200);
  const [multiline, clipped] = rowsOf(
    `a[^m] b[^l]\n\n[^m]: first line\n    second line\n\n[^l]: ${long}\n`,
  );
  assert.equal(rowLabel(multiline!), "1. first line");
  assert.equal(multiline!.text, "first line\nsecond line");
  assert.equal(rowLabel(clipped!).length, "2. ".length + 120);
  assert.match(rowLabel(clipped!), /…$/u);
});

test("each reference of a footnote is listed in the note's order", () => {
  const text = "one[^a]\ntwo\nthree[^a]\n\n[^a]: body\n";
  const [row] = rowsOf(text);
  assert.deepEqual(row!.references, [
    text.indexOf("[^a]"),
    text.indexOf("[^a]", text.indexOf("three")),
  ]);
  assert.deepEqual(linesAt(text, row!.references), [1, 3]);
});

test("two definitions with one label are two rows, each at its own definition", () => {
  const text = "x[^a]\n\n[^a]: first\n\n[^a]: second\n";
  const rows = rowsOf(text);
  assert.equal(new Set(rows.map((row) => row.key)).size, 2);
  assert.deepEqual(
    rows.map((row) => row.target).sort((a, b) => a - b),
    [text.indexOf("[^a]: first"), text.indexOf("[^a]: second")],
  );
  assert.equal(rows.filter((row) => row.number === undefined).length, 1);
});

test("a reference with no definition has no row", () => {
  assert.deepEqual(rowsOf("a[^missing] b\n"), []);
});
