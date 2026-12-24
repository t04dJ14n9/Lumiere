import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  parseTable,
  serializeTable,
  type CellRange,
} from "../../markdown/tables/model";
import type { MenuItem } from "../editor/api";
import { TableClipboard } from "./clipboard";
import { CellPaste } from "./cell-paste";
import { lineRemoval } from "./commands";
import { operateTable } from "../../markdown/tables/operations";
import { TableSelection } from "./selection";
import { TableToolbar } from "./toolbar";
import type { CellProjection } from "./projection";
import type { TableGrid } from "./grid";

const source = "| a | b |\n| --- | ---: |\n| first | second |";

function clipboardFixture() {
  let state = EditorState.create({
    doc: "first",
    selection: { anchor: 1, head: 4 },
  });
  const inner = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
    focus() {},
  } as EditorView;
  const grid = {
    block: { source },
    model: parseTable(source)!,
    root: { isConnected: true, focus() {} },
    // A writable note: the clipboard writes to it.
    outer: { focus() {}, state: EditorState.create() },
    replace(next: string) {
      grid.block.source = next;
      grid.model = parseTable(next)!;
    },
  } as unknown as TableGrid;
  const projection = {
    inner,
    active: { row: 1, column: 0 },
    close() {},
    open: () => true,
  } as unknown as CellProjection;
  const selection = {
    range: undefined as CellRange | undefined,
    activate(range: CellRange) {
      this.range = range;
    },
    highlight() {},
  } as TableSelection;
  const copied: string[] = [];
  let read: () => Promise<string> = async () => "pasted";
  let write: (text: string) => Promise<boolean> = async () => true;
  const clipboard = new TableClipboard(grid, projection, selection, {
    // The browser refuses, so the menu and keys write through the host.
    browserCopy: () => false,
    cellHtml: (text) => text,
    copy: (text) => {
      copied.push(text);
      return write(text);
    },
    paste: () => read(),
    wrap: () => false,
    clearFormatting: (text) => text,
    toggleFormatting: (text: string) => text,
    canFormat: false,
  });
  return {
    clipboard,
    inner,
    projection,
    grid,
    copied,
    selection,
    setRead(reader: () => Promise<string>) {
      read = reader;
    },
    setWrite(writer: (text: string) => Promise<boolean>) {
      write = writer;
    },
  };
}

test("cell clipboard menu copies and cuts selected raw text and pastes at the selection", async () => {
  const fixture = clipboardFixture();
  const position = { row: 1, column: 0 };
  const range = { anchor: position, head: position };
  fixture.clipboard.copyFromMenu(range, false);
  assert.deepEqual(fixture.copied, ["irs"]);
  await fixture.clipboard.copyFromMenu(range, true);
  assert.equal(fixture.inner.state.doc.toString(), "ft");
  await fixture.clipboard.pasteFromMenu(range);
  assert.equal(fixture.inner.state.doc.toString(), "fpastedt");
  assert.equal(fixture.clipboard.canFormat, false);
});

test("a Cut whose clipboard write fails keeps its cells", async () => {
  const fixture = clipboardFixture();
  const position = { row: 1, column: 0 };
  const range = { anchor: position, head: position };
  fixture.selection.range = range;
  fixture.setWrite(async () => false);
  await fixture.clipboard.copyFromMenu(range, true);
  assert.equal(fixture.grid.block.source, source);
});

test("a Cut clears its cells only once the write has succeeded", async () => {
  const fixture = clipboardFixture();
  const position = { row: 1, column: 0 };
  const range = { anchor: position, head: position };
  fixture.selection.range = range;
  let finish: (ok: boolean) => void = () => {};
  fixture.setWrite(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const cut = fixture.clipboard.copyFromMenu(range, true);
  assert.equal(fixture.grid.block.source, source, "cleared before the write");
  finish(true);
  await cut;
  assert.notEqual(fixture.grid.block.source, source);
});

test("a Cut whose cell changes during the write clears nothing, and says so", async () => {
  const fixture = clipboardFixture();
  let finish: (ok: boolean) => void = () => {};
  fixture.setWrite(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const cut = fixture.clipboard.copyFromMenu(
    { anchor: { row: 1, column: 0 }, head: { row: 1, column: 0 } },
    true,
  );
  // The cell editor moved on to another cell while the clipboard was written.
  (fixture.projection as { sessionRevision?: number }).sessionRevision = 7;
  finish(true);
  await assert.rejects(cut, /changed before Cut completed/);
  assert.equal(fixture.inner.state.doc.toString(), "first");
});

test("a Cut over a note that turns read-only during the write keeps its cells", async () => {
  const fixture = clipboardFixture();
  const position = { row: 1, column: 0 };
  const range = { anchor: position, head: position };
  fixture.selection.range = range;
  let finish: (ok: boolean) => void = () => {};
  fixture.setWrite(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const cut = fixture.clipboard.copyFromMenu(range, true);
  (fixture.grid as unknown as { outer: unknown }).outer = {
    focus() {},
    state: { readOnly: true },
  };
  finish(true);
  await cut;
  assert.equal(fixture.grid.block.source, source);
});

test("delayed clipboard paste refuses a changed table or cell selection", async () => {
  for (const change of ["table", "selection"] as const) {
    const fixture = clipboardFixture();
    let complete: (text: string) => void = () => {};
    fixture.setRead(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const position = { row: 1, column: 0 };
    const paste = fixture.clipboard.pasteFromMenu({
      anchor: position,
      head: position,
    });
    if (change === "table") {
      fixture.grid.block = {
        ...fixture.grid.block,
        source: source.replace("first", "changed"),
      };
    } else {
      fixture.inner.dispatch({ selection: { anchor: 0 } });
    }
    complete("late reply");
    await assert.rejects(paste, /changed before paste completed/);
    assert.equal(fixture.inner.state.doc.toString(), "first");
  }
});

test("Select all selects cell text while editing and the entire grid while selecting cells", () => {
  const fixture = clipboardFixture();
  let selected: CellRange | undefined;
  const selection = {
    projection: { inner: fixture.inner },
    grid: fixture.grid,
    range: undefined as CellRange | undefined,
    select(range: CellRange) {
      selected = range;
    },
  } as unknown as TableSelection;
  TableSelection.prototype.selectAll.call(selection);
  assert.equal(fixture.inner.state.selection.main.from, 0);
  assert.equal(fixture.inner.state.selection.main.to, 5);
  selection.range = {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 1 },
  };
  TableSelection.prototype.selectAll.call(selection);
  assert.deepEqual(selected, {
    anchor: { row: 0, column: 0 },
    head: { row: 1, column: 1 },
  });
});

for (const modifier of ["ctrlKey", "metaKey"] as const) {
  test(`${modifier}+C copies a grid column through the host without changing selection or text`, () => {
    const fixture = clipboardFixture();
    fixture.selection.range = {
      anchor: { row: 0, column: 1 },
      head: { row: 1, column: 1 },
    };
    const range = fixture.selection.range;
    let prevented = false;
    let stopped = false;
    const event = {
      key: "c",
      [modifier]: true,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {
        stopped = true;
      },
    } as unknown as KeyboardEvent;
    fixture.clipboard.keyDown(event);
    assert.deepEqual(fixture.copied, ["|      b |\n| -----: |\n| second |"]);
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.equal(fixture.selection.range, range);
    assert.equal(fixture.grid.block.source, source);
  });
}

test("copy shortcut leaves cell text and unrelated shortcuts to their editors", () => {
  const fixture = clipboardFixture();
  fixture.clipboard.keyDown({
    key: "c",
    ctrlKey: true,
  } as unknown as KeyboardEvent);
  fixture.selection.range = {
    anchor: { row: 0, column: 0 },
    head: { row: 1, column: 1 },
  };
  for (const extra of [
    { altKey: true },
    { shiftKey: true },
    { isComposing: true },
    { defaultPrevented: true },
  ]) {
    fixture.clipboard.keyDown({
      key: "c",
      ctrlKey: true,
      ...extra,
    } as unknown as KeyboardEvent);
  }
  fixture.clipboard.keyDown({ key: "c" } as unknown as KeyboardEvent);
  assert.deepEqual(fixture.copied, []);
});

test("a pasted Markdown table keeps its cells for every delimiter row GFM allows, short ones included", () => {
  const origin = { row: 0, column: 0 };
  // serializeTable writes `:-:`, `:--` and `--:` for narrow aligned columns.
  for (const delimiter of [
    "| :-: | --- |",
    "| :-- | --: |",
    "| - | -- |",
    "|-|-|",
    ":-: | --",
  ]) {
    const fixture = clipboardFixture();
    fixture.clipboard.pasting.pasteText(
      `| h1 | h2 |\n${delimiter}\n| 9 | 8 |`,
      {
        anchor: origin,
        head: origin,
      },
    );
    assert.deepEqual(
      parseTable(fixture.grid.block.source)!.rows.map((row) =>
        row.map((cell) => cell.text),
      ),
      [
        ["h1", "h2"],
        ["9", "8"],
      ],
      delimiter,
    );
  }
});

test("Paste as plain text keeps a copied Markdown table's rows as text", async () => {
  const pasted = "| h1 | h2 |\n| --- | --- |";
  const cellTexts = async (plainText: boolean) => {
    const fixture = clipboardFixture();
    const range = {
      anchor: { row: 1, column: 0 },
      head: { row: 1, column: 1 },
    };
    fixture.selection.range = range;
    Object.assign(fixture.selection, { highlight() {} });
    Object.assign(fixture.clipboard, {
      projection: { ...fixture.inner, inner: undefined, close() {} },
    });
    fixture.setRead(async () => pasted);
    await fixture.clipboard.pasteFromMenu(range, plainText);
    return parseTable(fixture.grid.block.source)!.rows.map((row) =>
      row.map((cell) => cell.text),
    );
  };
  // Paste reads the table cell for cell; plain text keeps its lines.
  assert.deepEqual((await cellTexts(false))[1], ["h1", "h2"]);
  assert.deepEqual(
    (await cellTexts(true)).slice(1).map((row) => row[0]),
    ["\\| h1 \\| h2 \\|", "\\| --- \\| --- \\|"],
  );
});

test("the menu's Paste as plain text asks for plain text", async () => {
  const requests: boolean[] = [];
  const position = { row: 1, column: 0 };
  const menus: MenuItem[][] = [];
  const grid = {
    model: parseTable(source)!,
    root: {},
  } as unknown as TableGrid;
  const toolbar = new TableToolbar(
    grid,
    {
      range: () => ({ anchor: position, head: position }),
      active: () => position,
      open: () => true,
      request() {},
      execute() {},
      selectAll() {},
    },
    {
      pasteFromMenu: async (_range: CellRange, plainText?: boolean) => {
        requests.push(plainText === true);
      },
    } as unknown as TableClipboard,
    (_owner, items) => {
      menus.push([...items]);
      return () => {};
    },
  );
  toolbar.showMenu(position, { x: 0, y: 0 });
  const item = (label: string) =>
    menus[0]!.find((candidate) => candidate.label === label)!;
  await item("Paste").run!();
  await item("Paste as plain text").run!();
  assert.deepEqual(requests, [false, true]);
});

test("pasted text is not a Markdown table when its delimiter row has another cell count than the header", () => {
  const fixture = clipboardFixture();
  const range = {
    anchor: { row: 0, column: 0 },
    head: { row: 1, column: 0 },
  };
  fixture.selection.range = range;
  fixture.clipboard.pasting.pasteText("a|b\n-", range);
  assert.deepEqual(
    parseTable(fixture.grid.block.source)!.rows.map((row) => row[0]!.text),
    ["a\\|b", "-"],
  );
});

test("a copy event over selected cells sets every flavour and no tab-separated text", () => {
  const fixture = clipboardFixture();
  const range = {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 1 },
  };
  fixture.selection.range = range;
  const data = new Map<string, string>();
  const event = {
    preventDefault() {},
    clipboardData: {
      setData(type: string, value: string) {
        data.set(type, value);
      },
    },
  } as unknown as ClipboardEvent;
  fixture.clipboard.copy(event, false);
  assert.equal(
    data.get("text/plain"),
    "| first | second |\n| ----- | -----: |",
  );
  assert.equal(data.get("text/markdown"), data.get("text/plain"));
  assert.match(data.get("text/html")!, /<th>first<\/th><th align="right">/);
  assert.deepEqual(JSON.parse(data.get("obsidian/table")!), {
    rows: [["first", "second"]],
    alignment: [null, "right"],
  });
});

test("one selected cell copies as its text, not as a table", () => {
  const fixture = clipboardFixture();
  const position = { row: 1, column: 1 };
  fixture.selection.range = { anchor: position, head: position };
  const data = new Map<string, string>();
  fixture.clipboard.copy(
    {
      preventDefault() {},
      clipboardData: {
        setData: (type: string, value: string) => data.set(type, value),
      },
    } as unknown as ClipboardEvent,
    false,
  );
  assert.equal(data.get("text/plain"), "second");
  assert.equal(data.has("obsidian/table"), false);
});

for (const [key, command] of [
  ["c", "copy"],
  ["x", "cut"],
] as const) {
  test(`Ctrl+${key.toUpperCase()} over selected cells runs the browser's ${command}, not the host's`, () => {
    const fixture = clipboardFixture();
    const commands: string[] = [];
    Object.assign(fixture.clipboard, {
      environment: {
        browserCopy: (name: string) => commands.push(name) > 0,
        copy: () => assert.fail("the host's clipboard is the last resort"),
      },
    });
    fixture.selection.range = {
      anchor: { row: 0, column: 0 },
      head: { row: 1, column: 1 },
    };
    fixture.clipboard.keyDown({
      key,
      ctrlKey: true,
      preventDefault() {},
      stopPropagation() {},
    } as unknown as KeyboardEvent);
    assert.deepEqual(commands, [command]);
  });
}

test("a cut block that is not whole lines is emptied, the caret in its first cell", () => {
  const fixture = clipboardFixture();
  const opened: unknown[] = [];
  Object.assign(fixture.projection, {
    open: (position: unknown, at: unknown) => opened.push([position, at]),
  });
  const range = {
    anchor: { row: 1, column: 1 },
    head: { row: 0, column: 0 },
  };
  fixture.clipboard.remove(range, true);
  fixture.clipboard.remove(range, false);
  assert.equal(
    fixture.grid.block.source,
    "|     |     |\n| --- | --: |\n|     |     |",
  );
  assert.deepEqual(opened, [
    [{ row: 0, column: 0 }, 0],
    [{ row: 1, column: 1 }, 0],
  ]);
});

test("an obsidian/table payload that is not rows of text is ignored for the text", () => {
  for (const rows of [
    [["Zed", 99]],
    [[{ toString: "x" }]],
    ["Zed"],
    [["Zed"], null],
    [[]],
    "Zed",
  ]) {
    const fixture = clipboardFixture();
    fixture.selection.range = {
      anchor: { row: 1, column: 0 },
      head: { row: 1, column: 1 },
    };
    const event = {
      defaultPrevented: false,
      clipboardData: {
        types: [],
        getData: (type: string) =>
          type === "obsidian/table" ? JSON.stringify({ rows }) : "plain\ttext",
      },
      preventDefault() {},
    };
    fixture.clipboard.pasting.paste(event as unknown as ClipboardEvent);
    assert.deepEqual(
      parseTable(fixture.grid.block.source)!.rows[1]!.map((cell) => cell.text),
      ["plain", "text"],
      JSON.stringify(rows),
    );
  }
});

test("paste prefers obsidian/table rows over plain text", () => {
  const fixture = clipboardFixture();
  const range = {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 1 },
  };
  fixture.selection.range = range;
  const event: {
    defaultPrevented: boolean;
    clipboardData: { types: string[]; getData(type: string): string };
    preventDefault(): void;
  } = {
    defaultPrevented: false,
    clipboardData: {
      types: [],
      getData(type: string) {
        if (type === "obsidian/table") {
          return JSON.stringify({
            rows: [["Zed", "99"]],
            alignment: ["", "right"],
          });
        }
        return "ignored\ttext";
      },
    },
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  fixture.clipboard.pasting.paste(event as unknown as ClipboardEvent);
  assert.match(fixture.grid.block.source, /Zed/);
  assert.match(fixture.grid.block.source, /99/);
  assert.doesNotMatch(fixture.grid.block.source, /ignored/);
});

test("cells copied from a table paste back cell for cell, quotes and tabs included", async () => {
  const fixture = clipboardFixture();
  const row = (index: number) => ({
    anchor: { row: index, column: 0 },
    head: { row: index, column: 1 },
  });
  const texts = () =>
    parseTable(fixture.grid.block.source)!.rows.map((cells) =>
      cells.map((cell) => cell.text),
    );
  for (const values of [
    ['"yes"', '""'],
    ["x\ty", "z"],
  ]) {
    fixture.grid.replace(serializeTable([["a", "b"], values], [null, null]));
    fixture.selection.range = row(1);
    await fixture.clipboard.copyFromMenu(row(1), false);
    const copied = fixture.copied.at(-1)!;
    assert.match(copied, /^\| .*\|\n\| -/);
    fixture.clipboard.pasting.pasteText(copied, row(2));
    assert.deepEqual(texts()[2], values);
  }
});

function cellPaste(data: Record<string, string>) {
  return {
    target: {},
    clipboardData: {
      types: Object.keys(data),
      getData: (type: string) => data[type] ?? "",
    },
  } as unknown as ClipboardEvent;
}

function openCellFixture() {
  const fixture = clipboardFixture();
  const opened: unknown[] = [];
  Object.assign(fixture.inner, { dom: { contains: () => true } });
  Object.assign(fixture.projection, {
    close() {},
    open: (position: unknown) => opened.push(position),
  });
  const paste = new CellPaste(
    fixture.grid,
    fixture.projection,
    fixture.selection,
    {},
  );
  return { ...fixture, paste, opened };
}

test("a paste into a cell fills cells from there, as a spreadsheet's or a table's text", () => {
  for (const text of [
    "x\ty\r\nz\tw\r\n",
    "| x | y |\n| - | - |\n| z | w |",
    "|x|y|\n|z|w|",
  ]) {
    const { paste, grid, opened } = openCellFixture();
    assert.equal(paste.paste(cellPaste({ "text/plain": text })), true);
    assert.deepEqual(
      grid.model.rows.map((row) => row.map((cell) => cell.text)),
      [
        ["a", "b"],
        ["x", "y"],
        ["z", "w"],
      ],
      text,
    );
    assert.deepEqual(opened, [{ row: 2, column: 1 }]);
  }
});

test("text that is one cell's stays with the cell's own paste", () => {
  for (const text of ["x", "x\ny", "x | y", "x\n"]) {
    const { paste, grid } = openCellFixture();
    assert.equal(paste.paste(cellPaste({ "text/plain": text })), false, text);
    assert.equal(grid.block.source, source);
  }
});

test("whole rows or columns are removed, a block is only emptied", () => {
  const table = parseTable(
    "| a | b | c |\n| - | - | - |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |",
  )!;
  const cells = (top: number, left: number, bottom: number, right: number) => ({
    anchor: { row: top, column: left },
    head: { row: bottom, column: right },
  });
  assert.deepEqual(lineRemoval(table, cells(1, 0, 1, 2), true), {
    operation: { type: "delete", axis: "row", from: 1, to: 1 },
    focus: { row: 0, column: 2 },
  });
  assert.deepEqual(lineRemoval(table, cells(2, 2, 0, 1), false), {
    operation: { type: "delete", axis: "column", from: 1, to: 2 },
    focus: { row: 0, column: 1 },
  });
  // Rows off the top or the bottom leave a line beside the table.
  assert.equal(lineRemoval(table, cells(0, 0, 1, 2), true)!.edge, -1);
  assert.equal(lineRemoval(table, cells(2, 0, 2, 2), false)!.edge, 1);
  const all = lineRemoval(table, cells(0, 0, 2, 2), true)!;
  assert.equal(all.edge, undefined);
  assert.equal(operateTable(table, all.operation), "");
  assert.equal(lineRemoval(table, cells(1, 0, 2, 1), true), undefined);
});

test("Cut of a grid selection removes its lines; a menu Cut of one cell empties it", async () => {
  const { clipboard, grid, selection } = clipboardFixture();
  const removed: CellRange[] = [];
  clipboard.removeLines = (range) => removed.push(range) > 0;
  const row = {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 1 },
  };
  selection.range = row;
  await clipboard.copyFromMenu(row, true);
  assert.deepEqual(removed, [row]);
  assert.equal(grid.block.source, source);
  delete selection.range;
  Object.assign(clipboard, { projection: { inner: undefined } });
  await clipboard.copyFromMenu({ anchor: row.anchor, head: row.anchor }, true);
  assert.equal(removed.length, 1);
  assert.equal(grid.model.rows[1]![0]!.text, "");
});

test("a paste into a cell is the table's when the clipboard shows several cells", () => {
  const html = "<p>a <b>bold</b> word</p>";
  const claims = (data: Record<string, string>) =>
    openCellFixture().paste.claims(cellPaste(data));
  for (const data of [
    { "obsidian/table": '{"rows":[["x"]]}' },
    { "text/html": "<table><tr><td>x</td></tr></table>", "text/plain": "x" },
    { "text/html": html, "text/plain": "x\ty" },
    { "text/html": html, "text/plain": "| x | y |" },
    {
      "vscode-editor-data": "{}",
      "text/html": html,
      "text/plain": "x\ty",
    },
  ] as Record<string, string>[]) {
    assert.equal(claims(data), true, JSON.stringify(data));
  }
  for (const data of [
    { "obsidian/table": '{"rows":[]}', "text/plain": "x" },
    { "text/html": html, "text/plain": "a bold word" },
    { "text/html": html, "text/plain": "this | that" },
    {
      "vscode-editor-data": "{}",
      "text/html": "<table></table>",
      "text/plain": "x",
    },
  ] as Record<string, string>[]) {
    assert.equal(claims(data), false, JSON.stringify(data));
  }
});

test("no paste is the table's without data, an open cell or a writable note", () => {
  const event = cellPaste({ "text/plain": "x\ty" });
  const { paste, inner, grid } = openCellFixture();
  assert.equal(paste.claims({ ...event, clipboardData: null }), false);
  Object.assign(inner, { dom: { contains: () => false } });
  assert.equal(paste.claims(event), false);
  Object.assign(inner, { dom: { contains: () => true } });
  Object.assign(grid.outer, { state: { readOnly: true } });
  assert.equal(paste.claims(event), false);
});

test("a table of one cell pasted into a cell is that cell's text", () => {
  const { paste, inner, grid } = openCellFixture();
  assert.equal(paste.paste(cellPaste({ "text/plain": "|x|" })), true);
  assert.equal(inner.state.doc.toString(), "fxt");
  assert.equal(grid.block.source, source);
});

test("lines pasted over a block of one row go into each of its cells", () => {
  const fixture = clipboardFixture();
  fixture.selection.range = {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 1 },
  };
  fixture.clipboard.pasting.paste(cellPaste({ "text/plain": "one\ntwo" }));
  assert.deepEqual(
    parseTable(fixture.grid.block.source)!.rows[1]!.map((cell) => cell.text),
    ["one<br>two", "one<br>two"],
  );
});

test("a table with text after a blank line is not read as cells", () => {
  const fixture = clipboardFixture();
  const position = { row: 1, column: 0 };
  fixture.selection.range = { anchor: position, head: position };
  fixture.clipboard.pasting.paste(
    cellPaste({ "text/plain": "| h |\n| - |\n\nrest" }),
  );
  assert.match(
    parseTable(fixture.grid.block.source)!.rows[1]![0]!.text,
    /<br><br>rest$/,
  );
});

test("a paste over selected cells keeps them selected, the caret in the last cell written", () => {
  const range = {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 1 },
  };
  for (const [text, caret] of [
    // One value fills the block.
    ["z", { row: 1, column: 1 }],
    // A larger grid runs past it, and the table grows.
    ["| 1 |\n| - |\n| 2 |", { row: 2, column: 1 }],
    ["1\t2\t3", { row: 1, column: 2 }],
  ] as const) {
    const fixture = clipboardFixture();
    const { grid, selection } = fixture;
    const replace = grid.replace.bind(grid);
    // As the controller does for a table that changes shape.
    grid.replace = (next: string) => {
      delete selection.range;
      return replace(next);
    };
    selection.range = range;
    fixture.clipboard.pasting.paste(cellPaste({ "text/plain": text }));
    assert.deepEqual(selection.range, { ...range, caret }, text);
  }
});

test("Select all from a cell that only has a caret, as a menu opens one, takes the grid", () => {
  const fixture = clipboardFixture();
  fixture.inner.dispatch({ selection: { anchor: 2 } });
  let selected: CellRange | undefined;
  TableSelection.prototype.selectAll.call({
    projection: fixture.projection,
    grid: fixture.grid,
    select(range: CellRange) {
      selected = range;
    },
  } as unknown as TableSelection);
  assert.deepEqual(selected, {
    anchor: { row: 0, column: 0 },
    head: { row: 1, column: 1 },
  });
});

test("a paste over one selected cell goes in at its caret, as there is no block of one", () => {
  const position = { row: 1, column: 0 };
  const range = { anchor: position, head: position };
  const opened: unknown[] = [];
  const written: string[] = [];
  let state = EditorState.create({ doc: "first", selection: { anchor: 5 } });
  const selection = {
    range: range as CellRange | undefined,
    gridCursor: 5,
  } as TableSelection;
  const projection = {
    inner: {
      get state() {
        return state;
      },
      dispatch(spec: TransactionSpec) {
        state = state.update(spec).state;
      },
      focus() {},
    },
    active: position,
    open(_position: unknown, at: unknown) {
      opened.push(at);
      delete selection.range;
      return true;
    },
  } as unknown as CellProjection;
  const pasting = new CellPaste(
    {
      outer: { state: EditorState.create() },
      replace: (next: string) => written.push(next),
    } as unknown as TableGrid,
    projection,
    selection,
    {},
  );
  pasting.pasteText(" more", range);
  assert.deepEqual(opened, [{ anchor: 5, head: 5 }]);
  assert.equal(state.doc.toString(), "first more");
  assert.deepEqual(written, []);
});
