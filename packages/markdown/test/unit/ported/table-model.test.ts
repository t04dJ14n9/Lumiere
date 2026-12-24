import { test } from "node:test";
import assert from "node:assert/strict";
import { blockFlavours } from "../../../src/markdown/tables/clipboard-formats";
import { splitTabSeparated } from "../../../src/markdown/tables/tab-separated";
import {
  cellAtOffset,
  cellText,
  insertColumn,
  insertRow,
  parseTable,
  rangeTexts,
  writeCells,
} from "../../../src/markdown/tables/model";

const source =
  "| Name | Value | Notes |\n| --- | ---: | :---: |\n| Alpha | 10 | A \\| pipe |\n| Beta | 20 | `code` |";

test("table ranges select exact source cells and preserve escaped pipes and alignments", () => {
  const table = parseTable(source)!;
  assert.deepEqual(table.alignments, [null, "right", "center"]);
  assert.equal(table.rows[1]![2]!.text, "A \\| pipe");
  for (const row of table.rows) {
    for (const cell of row) {
      assert.equal(source.slice(cell.from, cell.to), cell.text);
    }
  }
  assert.equal(cellText("a|b\nnext"), "a\\|b<br>next");
  assert.equal(cellText("a\\|b"), "a\\|b");
});

test("rectangular clipboard and paste grow the table without destroying untouched cells", () => {
  const table = parseTable(source)!;
  const range = { anchor: { row: 1, column: 0 }, head: { row: 2, column: 1 } };
  assert.equal(
    blockFlavours(table, range, String)[0]![1],
    "| Alpha |  10 |\n| ----- | --: |\n| Beta  |  20 |",
  );
  const next = parseTable(
    writeCells(table, range, [
      ["One", "1"],
      ["Two", "2"],
      ["Three", "3"],
    ]),
  )!;
  assert.equal(next.rows.length, 4);
  assert.equal(next.rows[1]![2]!.text, "A \\| pipe");
  assert.equal(next.rows[3]![1]!.text, "3");
  const cleared = parseTable(writeCells(next, range, [[""]]))!;
  assert.equal(cleared.rows[2]![0]!.text, "");
  assert.equal(cleared.rows[2]![2]!.text, "`code`");
});

test("structural inserts preserve the header and column alignment", () => {
  const row = parseTable(insertRow(parseTable(source)!, 1))!;
  assert.equal(row.rows[2]![0]!.text, "");
  assert.equal(row.rows[3]![0]!.text, "Beta");
  const column = parseTable(insertColumn(row, 0))!;
  assert.deepEqual(column.alignments, [null, null, "right", "center"]);
  assert.equal(column.rows[0]![2]!.text, "Value");
  assert.equal(parseTable("just text\n---"), undefined);
});

test("short table separators retain HTML line breaks and empty trailing cells", () => {
  const table = parseTable(
    "| A | B | C |\n| - | - | - |\n| first<br/><br/>second | | |",
  )!;
  assert.deepEqual(table.alignments, [null, null, null]);
  assert.deepEqual(
    table.rows[1]!.map((cell) => cell.text),
    ["first<br/><br/>second", "", ""],
  );
});

test("pasted text splits into rows and tab-separated cells", () => {
  assert.deepEqual(splitTabSeparated("a\tb\r\nc\td\r\n"), [
    ["a", "b"],
    ["c", "d"],
  ]);
  assert.deepEqual(splitTabSeparated("one"), [["one"]]);
});

test("range texts keep source escapes, as a copied table does", () => {
  const table = parseTable(source)!;
  const range = { anchor: { row: 2, column: 2 }, head: { row: 1, column: 1 } };
  assert.deepEqual(rangeTexts(table, range), [
    ["10", "A \\| pipe"],
    ["20", "`code`"],
  ]);
  assert.match(
    blockFlavours(table, range, String)[0]![1],
    /^\| {2}10 \| A \\\| pipe \|/,
  );
});

test("an offset inside a cell's padding finds that cell", () => {
  const table = parseTable(source)!;
  const beta = table.rows[2]![0]!;
  assert.deepEqual(cellAtOffset(table, beta.rawFrom), { row: 2, column: 0 });
  assert.deepEqual(cellAtOffset(table, beta.to), { row: 2, column: 0 });
  assert.equal(cellAtOffset(table, source.length + 5), undefined);
});
