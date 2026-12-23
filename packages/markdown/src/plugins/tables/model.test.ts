import test from "node:test";
import assert from "node:assert/strict";
import {
  copyCells,
  copyCellsHtml,
  copyCellsMarkdown,
  copyCellsObsidian,
  pastedCells,
  pastedMarkdownCells,
  tabularCells,
} from "../../markdown/tables/clipboard-formats";
import {
  cellText,
  parseTable,
  serializeTable,
  writeCells,
} from "../../markdown/tables/model";

test("serialization pads cell values by column alignment and expands every delimiter", () => {
  assert.equal(
    serializeTable(
      [
        ["wide", "center", "right", "left"],
        ["a", "x", "1", "z"],
        ["", "", "", ""],
      ],
      [null, "center", "right", "left"],
    ),
    [
      "| wide | center | right | left |",
      "| ---- | :----: | ----: | :--- |",
      "| a    |   x    |     1 | z    |",
      "|      |        |       |      |",
    ].join("\n"),
  );
  assert.equal(
    serializeTable(
      [
        ["a", "b", "c"],
        ["", "", ""],
      ],
      [null, "center", "right"],
    ),
    "| a   |  b  |   c |\n| --- | :-: | --: |\n|     |     |     |",
  );
});

test("every write aligns the entire table, including omitted cells and existing inline Markdown", () => {
  const table = parseTable(
    "| a | b | c |\n|---|:-:|--:|\n| **b** |\n| x | y | z |",
  )!;
  const next = writeCells(
    table,
    { anchor: { row: 1, column: 2 }, head: { row: 1, column: 2 } },
    [["a|b"]],
  );
  assert.equal(
    next,
    "| a     |  b  |    c |\n| ----- | :-: | ---: |\n| **b** |     | a\\|b |\n| x     |  y  |    z |",
  );
  assert.deepEqual(parseTable(next)!.alignments, table.alignments);
});

test("pasting ragged rows leaves the cells a short row does not cover as they were", () => {
  const table = parseTable("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |")!;
  const body = (values: string[][], row: number, column: number) =>
    parseTable(
      writeCells(
        table,
        { anchor: { row, column }, head: { row, column } },
        values,
      ),
    )!.rows.map((cells) => cells.map((cell) => cell.text));
  assert.deepEqual(body([["X", "Y"], ["Z"]], 1, 0).slice(1), [
    ["X", "Y"],
    ["Z", "4"],
  ]);
  assert.deepEqual(body([["X"], ["Y", "Z"]], 1, 0).slice(1), [
    ["X", "2"],
    ["Y", "Z"],
  ]);
  // Cells the table does not have yet are still created empty.
  assert.deepEqual(body([["P", "Q"], ["R"]], 2, 1), [
    ["a", "b", ""],
    ["1", "2", ""],
    ["3", "P", "Q"],
    ["", "R", ""],
  ]);
});

test("pipe escaping is idempotent, retains typed backslashes and keeps code pipes within one cell", () => {
  for (let count = 0; count <= 5; count++) {
    const text = `x${"\\".repeat(count)}|y\\z`;
    const encoded = cellText(text);
    assert.equal(
      encoded,
      `x${"\\".repeat(count + (count % 2 === 0 ? 1 : 0))}|y\\z`,
    );
    assert.equal(cellText(encoded), encoded);
    const source = serializeTable(
      [
        ["a", "b"],
        [text, "tail"],
      ],
      [null, "right"],
    );
    const table = parseTable(source)!;
    assert.equal(table.rows[1]![0]!.text, encoded);
    assert.equal(table.rows[1]![1]!.text, "tail");
    assert.equal(
      serializeTable(
        table.rows.map((row) => row.map((cell) => cell.text)),
        table.alignments,
      ),
      source,
    );
  }
  assert.equal(cellText("**b** `c|d`\r\ntwo"), "**b** `c\\|d`<br>two");
  assert.equal(cellText("\\"), "\\");
});

test("padding counts UTF-16 code units, as Obsidian 1.14.4 does (measured), for CJK, emoji, combining marks and ZWJ sequences", () => {
  // Obsidian 1.14.4: `| 中文  |` (2 + 1 pad), `| 😀  |` (2 + 1 pad), `| é  |`
  // (2 + 1 pad) and a 8-unit family emoji widening the whole column to 8.
  assert.equal(
    serializeTable([["h"], ["中文"]], [null]),
    "| h   |\n| --- |\n| 中文  |",
  );
  assert.equal(
    serializeTable([["h"], ["😀"]], [null]),
    "| h   |\n| --- |\n| 😀  |",
  );
  assert.equal(
    serializeTable([["h"], ["e\u0301"]], [null]),
    "| h   |\n| --- |\n| e\u0301  |",
  );
  const family = "👨‍👩‍👧";
  assert.equal(family.length, 8);
  assert.equal(
    serializeTable([["h"], [family]], [null]),
    `| h        |\n| -------- |\n| ${family} |`,
  );
  // Aligned cells pad on the side the alignment asks for, by the same measure.
  assert.equal(
    serializeTable([["h"], ["中文"]], ["right"]),
    "|   h |\n| --: |\n|  中文 |",
  );
});

test("rectangular clipboard serialization includes every column in either selection direction", () => {
  const table = parseTable(
    "| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |",
  )!;
  for (const range of [
    { anchor: { row: 1, column: 0 }, head: { row: 2, column: 1 } },
    { anchor: { row: 2, column: 1 }, head: { row: 1, column: 0 } },
    { anchor: { row: 1, column: 1 }, head: { row: 2, column: 0 } },
  ]) {
    assert.equal(copyCells(table, range), "1\t2\n4\t5");
  }
});

test("copy emits markdown, HTML and obsidian/table flavors like Obsidian", () => {
  const table = parseTable(
    ["| a | b | c |", "|---|--:|---|", "| 1 | 2 | 3 |", "| 4 | 5 | 6 |"].join(
      "\n",
    ),
  )!;
  const range = {
    anchor: { row: 0, column: 0 },
    head: { row: 2, column: 1 },
  };
  const markdown = copyCellsMarkdown(table, range);
  assert.match(markdown, /^\| a +\|/);
  assert.match(markdown, /\| --- \| --: \|/);
  assert.match(markdown, /\| 1\s+\|\s+2 \|/);
  const html = copyCellsHtml(table, range);
  assert.match(html, /<!-- vscodian-table -->/);
  assert.match(html, /<th>a<\/th><th>b<\/th>/);
  assert.match(html, /<td>1<\/td><td>2<\/td>/);
  const structured = copyCellsObsidian(table, range);
  assert.deepEqual(structured.rows, [
    ["a", "b"],
    ["1", "2"],
    ["4", "5"],
  ]);
  assert.deepEqual(structured.alignment, ["", "right"]);
});

test("pastedMarkdownCells skips the alignment row", () => {
  assert.deepEqual(
    pastedMarkdownCells(["| a | b |", "| --- | --- |", "| 1 | 2 |"].join("\n")),
    [
      ["a", "b"],
      ["1", "2"],
    ],
  );
});

test("pastedMarkdownCells keeps escaped pipes inside their cell", () => {
  assert.deepEqual(pastedMarkdownCells("| h | q |\n| - | - |\n| a\\|b | c |"), [
    ["h", "q"],
    ["a|b", "c"],
  ]);
});

test("pastedMarkdownCells keeps dash-only body rows and rows without a pipe", () => {
  assert.deepEqual(
    pastedMarkdownCells(
      "| k | v |\n| --- | --- |\n| a | 1 |\n| - | - |\n| b | 2 |",
    ),
    [
      ["k", "v"],
      ["a", "1"],
      ["-", "-"],
      ["b", "2"],
    ],
  );
  assert.deepEqual(pastedMarkdownCells("| h |\n| --- |\n| - |"), [
    ["h"],
    ["-"],
  ]);
  assert.deepEqual(pastedMarkdownCells("| h | j |\n| - | - |\n| x | y |\nz"), [
    ["h", "j"],
    ["x", "y"],
    ["z", ""],
  ]);
});

test("pastedCells keeps tabs and line breaks inside a quoted spreadsheet cell", () => {
  assert.deepEqual(
    pastedCells('name\tnote\nA\t"line1\nline2"\nB\t"x\ty"\r\n'),
    [
      ["name", "note"],
      ["A", "line1\nline2"],
      ["B", "x\ty"],
    ],
  );
  assert.deepEqual(pastedCells('"say ""hi"""\t""\n"a""b"\tc'), [
    ['say "hi"', ""],
    ['a"b', "c"],
  ]);
});

test("pastedCells leaves quotes that do not wrap a whole cell as typed", () => {
  assert.deepEqual(pastedCells('5" pipe\tsaid "hi"\n"open\tb\n"x"y\tz'), [
    ['5" pipe', 'said "hi"'],
    ['"open', "b"],
    ['"x"y', "z"],
  ]);
});

test("a pasted quoted spreadsheet cell becomes one table cell with <br> and escaped pipes", () => {
  const table = parseTable("| a | b |\n| --- | --- |\n| 1 | 2 |")!;
  const origin = { row: 1, column: 0 };
  const next = writeCells(
    table,
    { anchor: origin, head: origin },
    pastedCells('A\t"x|y\nz"'),
  );
  assert.deepEqual(
    parseTable(next)!.rows.map((row) => row.map((cell) => cell.text)),
    [
      ["a", "b"],
      ["A", "x\\|y<br>z"],
    ],
  );
});

test("tabularCells reads Markdown tables, fenced rows and tab-separated text", () => {
  const grid = [
    ["a", "b"],
    ["1", "2"],
  ];
  for (const text of [
    "a | b\n--- | ---\n1 | 2",
    "\n\n| a | b |\r\n| 1 | 2 |\r\n\r\n",
    "  | a | b |  \r  | 1 | 2 |",
    "a\tb\r\n1\t2\r\n",
  ]) {
    assert.deepEqual(tabularCells(text), grid, text);
  }
  assert.deepEqual(tabularCells("| a | b |"), [["a", "b"]]);
  // A spreadsheet's empty rows and its text come as they are.
  assert.deepEqual(tabularCells("\t\n a\tx\\|y\n\t\n"), [
    ["", ""],
    [" a", "x\\|y"],
    ["", ""],
  ]);
  assert.deepEqual(tabularCells("| x\\|y | z |"), [["x|y", "z"]]);
  assert.deepEqual(tabularCells("| a | b |\n| 1 |"), [
    ["a", "b"],
    ["1", ""],
  ]);
});

test("tabularCells gives nothing for text that is not tabular", () => {
  for (const text of [
    "",
    "word",
    "one\ntwo",
    "this | that",
    "| a |\n\n| 1 |",
    "a | b\n- | -\n\n1 | 2",
  ]) {
    assert.equal(tabularCells(text), undefined, text);
  }
});

test("tabularCells drops an empty header row only from converted HTML", () => {
  const text = "|   |   |\n| - | - |\n| 1 | 2 |";
  assert.deepEqual(tabularCells(text, true), [["1", "2"]]);
  assert.deepEqual(tabularCells(text), [
    ["", ""],
    ["1", "2"],
  ]);
});
