import test from "node:test";
import assert from "node:assert/strict";
import {
  blockFlavours,
  cellFlavours,
  cellLine,
  pastedObsidianGrid,
  plainCells,
  shownCellText,
  tabularGrid,
} from "../../markdown/tables/clipboard-formats";
import { splitTabSeparated } from "../../markdown/tables/tab-separated";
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
    assert.equal(
      blockFlavours(table, range, String)[0]![1],
      "| 1   | 2   |\n| --- | --- |\n| 4   | 5   |",
    );
  }
});

test("a copied block is a Markdown table, the same as HTML, and its cells", () => {
  const table = parseTable(
    [
      "| Name | Qty | N |",
      "| :--- | --: | --- |",
      "| a\\|b | **1** | x<br>y |",
      "| 中文 | 22 | 🙂 |",
    ].join("\n"),
  )!;
  const range = { anchor: { row: 0, column: 0 }, head: { row: 2, column: 1 } };
  const flavours = new Map(blockFlavours(table, range, (cell) => `[${cell}]`));
  const markdown = [
    "| Name |   Qty |",
    "| :--- | ----: |",
    "| a\\|b | **1** |",
    "| 中文   |    22 |",
  ].join("\n");
  assert.equal(flavours.get("text/plain"), markdown);
  assert.equal(flavours.get("text/markdown"), markdown);
  assert.equal(
    flavours.get("text/html"),
    '<!-- vscodian --><table><thead><tr><th align="left">[Name]</th>' +
      '<th align="right">[Qty]</th></tr></thead><tbody>' +
      '<tr><td align="left">[a|b]</td><td align="right">[**1**]</td></tr>' +
      '<tr><td align="left">[中文]</td><td align="right">[22]</td></tr>' +
      "</tbody></table>",
  );
  assert.deepEqual(JSON.parse(flavours.get("obsidian/table")!), {
    rows: [
      ["Name", "Qty"],
      ["a\\|b", "**1**"],
      ["中文", "22"],
    ],
    alignment: ["left", "right"],
  });
});

test("a block of one row is a header and its delimiter, with no body in the HTML", () => {
  const table = parseTable("| a | b |\n|---|---|\n| 1 | 2 |")!;
  const range = { anchor: { row: 1, column: 0 }, head: { row: 1, column: 1 } };
  const flavours = new Map(blockFlavours(table, range, String));
  assert.equal(flavours.get("text/plain"), "| 1   | 2   |\n| --- | --- |");
  assert.equal(
    flavours.get("text/html"),
    "<!-- vscodian --><table><thead><tr><th>1</th><th>2</th></tr></thead></table>",
  );
  assert.deepEqual(JSON.parse(flavours.get("obsidian/table")!).alignment, [
    null,
    null,
  ]);
});

test("a cell's copied text reads as it shows: pipes and line breaks, code spans' breaks kept", () => {
  assert.equal(
    shownCellText("a\\|b<BR>`x\\|y<br>`<br/>"),
    "a|b\n`x|y<br>`<br/>",
  );
  assert.deepEqual(cellFlavours("a\\|b<br>c", String), [
    ["text/plain", "a|b\nc"],
    ["text/markdown", "a|b\nc"],
    ["text/html", "<!-- vscodian -->a|b<br>c"],
  ]);
});

test("a cell's lines end at <br>, not at one in a code span", () => {
  const cell = "one<br>`<br>`two<br>";
  assert.deepEqual(cellLine(cell, 0), { from: 0, to: 3, end: 7 });
  assert.deepEqual(cellLine(cell, 3), { from: 0, to: 3, end: 7 });
  assert.deepEqual(cellLine(cell, 9), { from: 7, to: 16, end: 20 });
  assert.deepEqual(cellLine(cell, 20), { from: 20, to: 20, end: 20 });
  // A `<br>` in a code span ends no line.
  assert.deepEqual(cellLine("one `<br>`", 2), { from: 0, to: 10, end: 10 });
});

test("a copied cells payload is padded to its width, with unknown alignments as none", () => {
  assert.deepEqual(
    pastedObsidianGrid(
      '{"rows":[["a","b"],[null]],"alignment":["center","nope"]}',
    ),
    {
      rows: [
        ["a", "b"],
        ["", ""],
      ],
      alignment: ["center", null],
    },
  );
  assert.deepEqual(pastedObsidianGrid('{"rows":[["a"]]}'), { rows: [["a"]] });
});

test("pasted text that is no table splits, fills a block, or is the cell's", () => {
  // At a caret, lines are one cell's; tabs split.
  assert.equal(plainCells("one\ntwo\n"), undefined);
  assert.equal(plainCells('"yes"'), undefined);
  assert.deepEqual(plainCells("a\tb\n\n"), [["a", "b"]]);
  // Over a block of rows, lines split too.
  assert.deepEqual(plainCells("one\r\ntwo", 2), [["one"], ["two"]]);
  // Otherwise the whole text goes into every cell, quotes and all, except
  // lines that are one quoted spreadsheet field.
  assert.deepEqual(plainCells('"yes"\n', 2), [['"yes"']]);
  assert.deepEqual(plainCells("one\ntwo", 1), [["one\ntwo"]]);
  assert.deepEqual(plainCells('"one\ntwo"', 1), [["one\ntwo"]]);
});

test("a write fills the selected cells with one row or column of values", () => {
  const table = parseTable(
    "| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |",
  )!;
  const block = { anchor: { row: 1, column: 0 }, head: { row: 2, column: 2 } };
  const texts = (source: string) =>
    parseTable(source)!.rows.map((row) => row.map((cell) => cell.text));
  assert.deepEqual(texts(writeCells(table, block, [["x", "y"]])).slice(1), [
    ["x", "y", "3"],
    ["x", "y", "6"],
  ]);
  assert.deepEqual(texts(writeCells(table, block, [["x"], ["y"]])).slice(1), [
    ["x", "x", "x"],
    ["y", "y", "y"],
  ]);
});

test("pasted alignments go to new columns, and to all from the header row", () => {
  const table = parseTable("| a | b |\n|:--|---|\n| 1 | 2 |")!;
  const at = (row: number, column: number) => ({
    anchor: { row, column },
    head: { row, column },
  });
  const alignments = (row: number) =>
    parseTable(
      writeCells(
        table,
        at(row, 0),
        [["x", "y", "z"]],
        [null, "center", "right"],
      ),
    )!.alignments;
  assert.deepEqual(alignments(0), [null, "center", "right"]);
  assert.deepEqual(alignments(1), ["left", null, "right"]);
  assert.deepEqual(
    parseTable(writeCells(table, at(0, 0), [["x"]]))!.alignments,
    ["left", null],
  );
});

const rowsOf = (text: string, fromHtml = false) =>
  tabularGrid(text, fromHtml)?.rows;

test("a pasted Markdown table skips its delimiter row", () => {
  assert.deepEqual(
    rowsOf(["| a | b |", "| --- | --- |", "| 1 | 2 |"].join("\n")),
    [
      ["a", "b"],
      ["1", "2"],
    ],
  );
});

test("a pasted Markdown table keeps escaped pipes inside their cell", () => {
  assert.deepEqual(rowsOf("| h | q |\n| - | - |\n| a\\|b | c |"), [
    ["h", "q"],
    ["a|b", "c"],
  ]);
});

test("a pasted Markdown table keeps dash-only body rows and rows without a pipe", () => {
  assert.deepEqual(
    rowsOf("| k | v |\n| --- | --- |\n| a | 1 |\n| - | - |\n| b | 2 |"),
    [
      ["k", "v"],
      ["a", "1"],
      ["-", "-"],
      ["b", "2"],
    ],
  );
  assert.deepEqual(rowsOf("| h |\n| --- |\n| - |"), [["h"], ["-"]]);
  assert.deepEqual(rowsOf("| h | j |\n| - | - |\n| x | y |\nz"), [
    ["h", "j"],
    ["x", "y"],
    ["z", ""],
  ]);
});

test("tabbed text keeps tabs and line breaks inside a quoted spreadsheet cell", () => {
  assert.deepEqual(
    splitTabSeparated('name\tnote\nA\t"line1\nline2"\nB\t"x\ty"\r\n'),
    [
      ["name", "note"],
      ["A", "line1\nline2"],
      ["B", "x\ty"],
    ],
  );
  assert.deepEqual(splitTabSeparated('"say ""hi"""\t""\n"a""b"\tc'), [
    ['say "hi"', ""],
    ['a"b', "c"],
  ]);
});

test("tabbed text leaves quotes that do not wrap a whole cell as typed", () => {
  assert.deepEqual(splitTabSeparated('5" pipe\tsaid "hi"\n"open\tb\n"x"y\tz'), [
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
    splitTabSeparated('A\t"x|y\nz"'),
  );
  assert.deepEqual(
    parseTable(next)!.rows.map((row) => row.map((cell) => cell.text)),
    [
      ["a", "b"],
      ["A", "x\\|y<br>z"],
    ],
  );
});

test("tabularGrid reads Markdown tables, fenced rows and tab-separated text", () => {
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
    assert.deepEqual(rowsOf(text), grid, text);
  }
  assert.deepEqual(rowsOf("| a | b |"), [["a", "b"]]);
  // A spreadsheet's empty rows and its text come as they are.
  assert.deepEqual(rowsOf("\t\n a\tx\\|y\n\t\n"), [
    ["", ""],
    [" a", "x\\|y"],
    ["", ""],
  ]);
  assert.deepEqual(rowsOf("| x\\|y | z |"), [["x|y", "z"]]);
  assert.deepEqual(rowsOf("| a | b |\n| 1 |"), [
    ["a", "b"],
    ["1", ""],
  ]);
});

test("tabularGrid gives nothing for text that is not tabular", () => {
  for (const text of [
    "",
    "word",
    "one\ntwo",
    "this | that",
    "| a |\n\n| 1 |",
    "a | b\n- | -\n\n1 | 2",
  ]) {
    assert.equal(rowsOf(text), undefined, text);
  }
});

test("tabularGrid drops an empty header row only from converted HTML", () => {
  const text = "|   |   |\n| - | - |\n| 1 | 2 |";
  assert.deepEqual(rowsOf(text, true), [["1", "2"]]);
  assert.deepEqual(rowsOf(text), [
    ["", ""],
    ["1", "2"],
  ]);
});
