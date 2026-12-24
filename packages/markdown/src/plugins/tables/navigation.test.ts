import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { Direction, type EditorView } from "@codemirror/view";
import {
  parseTable,
  rangeTexts,
  type CellPosition,
  type CellRange,
} from "../../markdown/tables/model";
import { TableKeyboard } from "./keyboard";
import { noteMotionKeys } from "./note-motion-keys";
import {
  cellArrow,
  entersTable,
  navigationKey,
  reachesIntoTable,
} from "./navigation";
import type { TableGrid } from "./grid";
import type { CellProjection } from "./projection";
import type { TableSelection } from "./selection";

const source = "| a | b | c |\n|---|:-:|--:|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |";

function keyboardFixture(position: CellPosition, standalone = false) {
  const prefix = standalone ? "" : "Before\n\n";
  let state = EditorState.create({
    doc: prefix + source + (standalone ? "" : "\n\nAfter"),
  });
  const opened: {
    position: CellPosition;
    selection: number | "all" | undefined;
  }[] = [];
  const requested: (CellPosition | undefined)[] = [];
  const replacements: string[] = [];
  const projection = {
    active: position as CellPosition | undefined,
    inner: undefined,
    open(position: CellPosition, selection?: number | "all") {
      this.active = position;
      opened.push({ position, selection });
      return true;
    },
    close() {
      this.active = undefined;
    },
  };
  const outer = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
    focus() {},
  } as EditorView;
  const grid = {
    outer,
    model: parseTable(source)!,
    block: { source },
    start: () => prefix.length,
    commandGroup: () => "table-test",
    replace(text: string) {
      replacements.push(text);
      return true;
    },
  } as unknown as TableGrid;
  const keyboard = new TableKeyboard(
    grid,
    projection as unknown as CellProjection,
    {
      highlight() {},
    } as TableSelection,
    {
      request: (position) => {
        requested.push(position);
      },
      deactivate() {},
      menu() {},
    },
  );
  return { keyboard, opened, requested, replacements, outer };
}

test("Tab, Shift+Tab and Enter route to the expected cells without changing existing rows", () => {
  const examples = [
    { from: { row: 1, column: 0 }, step: [0, 1], to: { row: 1, column: 1 } },
    { from: { row: 1, column: 2 }, step: [0, 1], to: { row: 2, column: 0 } },
    { from: { row: 2, column: 0 }, step: [0, -1], to: { row: 1, column: 2 } },
    { from: { row: 1, column: 2 }, step: [1, 0], to: { row: 2, column: 2 } },
  ];
  for (const { from, step, to } of examples) {
    const fixture = keyboardFixture(from);
    assert.equal(fixture.keyboard.move(step[0]!, step[1]!), true);
    assert.deepEqual(fixture.opened, [{ position: to, selection: "all" }]);
    assert.deepEqual(fixture.replacements, []);
  }
});

test("Tab at the final cell and Enter on the final row append exactly one aligned empty row", () => {
  for (const { position, step, column } of [
    { position: { row: 2, column: 2 }, step: [0, 1], column: 0 },
    { position: { row: 2, column: 1 }, step: [1, 0], column: 1 },
  ]) {
    const fixture = keyboardFixture(position);
    fixture.keyboard.move(step[0]!, step[1]!);
    assert.deepEqual(fixture.requested, [{ row: 3, column }]);
    assert.equal(fixture.replacements.length, 1);
    const table = parseTable(fixture.replacements[0]!)!;
    assert.equal(table.rows.length, 4);
    assert.deepEqual(
      table.rows[3]!.map((cell) => cell.text),
      ["", "", ""],
    );
    assert.deepEqual(table.alignments, [null, "center", "right"]);
    assert.equal(table.source.split("\n").at(-1), "|     |     |     |");
  }
});

test("ArrowDown leaves without adding a table row and ArrowUp entry retains the exit column", () => {
  const fixture = keyboardFixture({ row: 2, column: 1 });
  assert.equal(fixture.keyboard.arrow({ row: 1, column: 0 }, false), true);
  assert.deepEqual(fixture.replacements, []);
  assert.equal(
    fixture.outer.state.selection.main.head,
    "Before\n\n".length + source.length + 1,
  );
  const bounds = {
    from: "Before\n\n".length,
    to: "Before\n\n".length + source.length,
  };
  assert.equal(entersTable(fixture.outer.state, bounds, -1), true);
  fixture.keyboard.enter(-1);
  assert.deepEqual(fixture.opened.at(-1)?.position, { row: 2, column: 1 });
});

test("Shift+Tab in the first header cell adds an empty header row above", () => {
  const fixture = keyboardFixture({ row: 0, column: 0 });
  assert.equal(fixture.keyboard.move(0, -1), true);
  assert.deepEqual(fixture.requested, [{ row: 0, column: 2 }]);
  assert.equal(
    fixture.replacements[0],
    "|     |     |     |\n| --- | :-: | --: |\n| a   |  b  |   c |\n| 1   |  2  |   3 |\n| 4   |  5  |   6 |",
  );
});

test("Shift+Tab in the first body cell goes to the last header cell", () => {
  const fixture = keyboardFixture({ row: 1, column: 0 });
  fixture.keyboard.move(0, -1);
  assert.deepEqual(fixture.opened, [
    { position: { row: 0, column: 2 }, selection: "all" },
  ]);
  assert.deepEqual(fixture.replacements, []);
});

test("ArrowUp leaves above the header; ArrowDown at EOF makes prose space, not a row", () => {
  const before = keyboardFixture({ row: 0, column: 0 });
  before.keyboard.arrow({ row: -1, column: 0 }, false);
  assert.equal(
    before.outer.state.doc.lineAt(before.outer.state.selection.main.head).text,
    "",
  );
  assert.deepEqual(before.replacements, []);
  const after = keyboardFixture({ row: 2, column: 2 }, true);
  after.keyboard.arrow({ row: 1, column: 0 }, false);
  assert.equal(after.outer.state.doc.toString(), source + "\n\n");
  assert.deepEqual(after.replacements, []);
  assert.equal(
    entersTable(after.outer.state, { from: 0, to: source.length }, -1),
    true,
  );
  after.keyboard.enter(-1);
  assert.deepEqual(after.opened.at(-1)?.position, { row: 2, column: 2 });
});

test("table entry only claims adjacent, empty document selections", () => {
  const doc = "Before\n\n" + source + "\n\nAfter";
  const bounds = { from: 8, to: 8 + source.length };
  const state = (anchor: number, head = anchor) =>
    EditorState.create({ doc, selection: { anchor, head } });
  assert.equal(entersTable(state(7), bounds, 1), true);
  assert.equal(entersTable(state(bounds.to + 1), bounds, -1), true);
  assert.equal(entersTable(state(0), bounds, 1), false);
  assert.equal(entersTable(state(doc.length), bounds, -1), false);
  assert.equal(
    entersTable(state(bounds.to + 1, bounds.to + 2), bounds, -1),
    false,
  );
});

test("horizontal arrows leave a cell only at text edges; vertical arrows respect wrapped text", () => {
  let state = EditorState.create({ doc: "abc", selection: { anchor: 1 } });
  let wrapped = false;
  const view = {
    get state() {
      return state;
    },
    composing: false,
    textDirectionAt: () => Direction.LTR,
    moveVertically: () => ({ head: 3 }),
    coordsAtPos: (position: number) => ({
      top: wrapped && position === 3 ? 20 : 0,
    }),
  } as unknown as EditorView;
  assert.equal(cellArrow(view, "ArrowLeft", false), undefined);
  assert.equal(cellArrow(view, "ArrowRight", false), undefined);
  state = state.update({ selection: { anchor: 0 } }).state;
  assert.deepEqual(cellArrow(view, "ArrowLeft", false), { row: 0, column: -1 });
  state = state.update({ selection: { anchor: 3 } }).state;
  assert.deepEqual(cellArrow(view, "ArrowRight", false), { row: 0, column: 1 });
  state = state.update({ selection: { anchor: 1 } }).state;
  wrapped = true;
  assert.equal(cellArrow(view, "ArrowDown", false), undefined);
  wrapped = false;
  assert.deepEqual(cellArrow(view, "ArrowDown", false), { row: 1, column: 0 });
  state = state.update({ selection: { anchor: 0, head: 3 } }).state;
  assert.equal(cellArrow(view, "ArrowRight", false), undefined);
});

function vimMode(
  options: {
    keys?: string;
    count?: string;
    motionCount?: string;
    operator?: string | null;
    insertMode?: boolean;
    visualMode?: boolean;
  } = {},
) {
  return {
    insertMode: options.insertMode ?? false,
    visualMode: options.visualMode ?? false,
    inputState: {
      keyBuffer: [...(options.keys ?? "")],
      prefixRepeat: [...(options.count ?? "")],
      motionRepeat: [...(options.motionCount ?? "")],
      operator: options.operator ?? null,
    },
  } as NonNullable<Parameters<typeof navigationKey>[1]>;
}

test("normal cell j/k and gj/gk hop one row even with a pending count", () => {
  // Vim keeps typed digits (and the g prefix) in its key buffer.
  for (const typed of ["", "2", "9", "123"]) {
    for (const keys of [typed, `${typed}g`]) {
      const mode = vimMode({ keys });
      assert.equal(navigationKey("j", mode), "ArrowDown");
      assert.equal(navigationKey("k", mode), "ArrowUp");
    }
  }
});

test("cell operators, visual and insert modes retain Vim's handling of j/k", () => {
  for (const options of [
    { operator: "delete" },
    { operator: "change", motionCount: "2" },
    { operator: "yank", count: "9" },
    { visualMode: true },
    { visualMode: true, count: "9" },
    { visualMode: true, keys: "g" },
    { visualMode: true, keys: "9" },
    { operator: "delete", keys: "2" },
    { keys: "9f" },
    { insertMode: true },
    { keys: "f" },
    { keys: "r" },
    { keys: "z" },
  ]) {
    for (const key of ["j", "k"]) {
      assert.equal(navigationKey(key, vimMode(options)), undefined);
    }
  }
});

test("existing arrows, h/l and pending horizontal keys retain their routing", () => {
  for (const mode of [undefined, vimMode(), vimMode({ insertMode: true })]) {
    assert.equal(navigationKey("ArrowDown", mode), "ArrowDown");
    assert.equal(navigationKey("ArrowUp", mode), "ArrowUp");
  }
  assert.equal(navigationKey("h", vimMode()), "ArrowLeft");
  assert.equal(navigationKey("l", vimMode()), "ArrowRight");
  assert.equal(navigationKey("j", undefined), undefined);
  assert.equal(navigationKey("Escape", vimMode()), undefined);
  for (const options of [
    { count: "9" },
    { keys: "g" },
    { operator: "delete" },
  ]) {
    for (const key of ["h", "l", "ArrowDown", "ArrowUp"]) {
      assert.equal(navigationKey(key, vimMode(options)), undefined);
    }
  }
});

test("collapsing a grid selection keeps Shift arrows extending a cell rectangle", () => {
  const model = parseTable(source)!;
  const opened: CellPosition[] = [];
  const selection = {
    range: {
      anchor: { row: 1, column: 0 },
      head: { row: 1, column: 2 },
    } as CellRange | undefined,
    select(range: CellRange) {
      this.range = range;
    },
  } as TableSelection;
  const projection = {
    open(position: CellPosition) {
      opened.push(position);
      delete selection.range;
      return true;
    },
  } as unknown as CellProjection;
  const grid = {
    // A writable note, whose cells open.
    outer: { state: EditorState.create() },
    model,
    root: { focus() {} },
    cells: model.rows.map((row) => row.map(() => ({ scrollIntoView() {} }))),
  } as unknown as TableGrid;
  const keyboard = new TableKeyboard(grid, projection, selection, {
    request() {},
    deactivate() {},
    menu() {},
  });
  keyboard.arrow({ row: 0, column: -1 }, false);
  assert.deepEqual(selection.range, {
    anchor: { row: 1, column: 0 },
    head: { row: 1, column: 0 },
  });
  assert.deepEqual(opened, []);
  keyboard.arrow({ row: 0, column: 1 }, true);
  keyboard.arrow({ row: 1, column: 0 }, true);
  assert.deepEqual(selection.range, {
    anchor: { row: 1, column: 0 },
    head: { row: 2, column: 1 },
  });
  assert.deepEqual(rangeTexts(model, selection.range!), [
    ["1", "2"],
    ["4", "5"],
  ]);
});

test("sideways keys at a table's edge reach into it rather than its hidden source", () => {
  const prefix = "before\n\n";
  const doc = EditorState.create({ doc: `${prefix}${source}\n\nafter` }).doc;
  const bounds = { from: prefix.length, to: prefix.length + source.length };
  const reaches = (head: number, direction: -1 | 1, deletes: boolean) =>
    reachesIntoTable(doc, bounds, { head, direction, deletes });
  const { from, to } = bounds;
  for (const deletes of [false, true]) {
    assert.equal(reaches(to + 1, -1, deletes), true, "line below");
    assert.equal(reaches(from - 1, 1, deletes), true, "line above");
    assert.equal(reaches(to + 2, -1, deletes), false);
    assert.equal(reaches(from - 2, 1, deletes), false);
    assert.equal(reaches(from - 1, -1, deletes), false);
    assert.equal(reaches(to + 1, 1, deletes), false);
  }
  assert.equal(reaches(from, -1, false), false, "Left leaves upwards");
  assert.equal(reaches(from, -1, true), true, "Backspace joins the header");
  assert.equal(reaches(to, 1, false), false, "Right leaves downwards");
  assert.equal(reaches(to, 1, true), true, "Delete joins the last row");
});

test("a note motion from a cell starts at the table's near edge", () => {
  const table = "| a |\n| - |\n| 1 |";
  let state = EditorState.create({ doc: `up\n\n${table}\n\ndown` });
  const opened: unknown[] = [];
  const outer = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
    focus() {},
  } as unknown as EditorView;
  const keyboard = new TableKeyboard(
    {
      outer,
      start: () => 4,
      block: { source: table },
      model: parseTable(table)!,
    } as unknown as TableGrid,
    {
      close() {},
      open: (position: unknown) => opened.push(position) > 0,
    } as unknown as CellProjection,
    { highlight() {} } as TableSelection,
    { request() {}, deactivate() {}, menu() {} },
  );
  const bindings = noteMotionKeys((direction, command) =>
    keyboard.leaveFor(direction, command),
  );
  const press = (key: string) =>
    bindings.find((binding) => binding.key === key)!.run!(outer);
  press("Mod-Home");
  assert.equal(state.selection.main.head, 0);
  press("Mod-End");
  assert.equal(state.selection.main.head, state.doc.length);
  assert.deepEqual(opened, []);
  // With nothing below the table, the note's end is its last cell's.
  state = EditorState.create({ doc: `up\n\n${table}` });
  press("Mod-End");
  assert.deepEqual(opened, [{ row: 1, column: 0 }]);
});

/** A keyboard over `range` selected in `source`, pressing Tab. */
function blockFixture(range: CellRange, t: TestContext) {
  // The keys look for a control in a cell's content, which Node has no DOM for.
  Object.assign(globalThis, { Element: class {} });
  t.after(() => Reflect.deleteProperty(globalThis, "Element"));
  const opened: CellPosition[] = [];
  const selection = {
    range: range as CellRange | undefined,
    highlight() {},
  } as TableSelection;
  const cellsOf = (markdown: string) =>
    parseTable(markdown)!.rows.map((row) =>
      row.map(() => ({ scrollIntoView() {} })),
    );
  const grid = {
    model: parseTable(source)!,
    cells: cellsOf(source),
    root: { focus() {} },
    outer: { state: EditorState.create() },
    replace(next: string) {
      grid.model = parseTable(next)!;
      grid.cells = cellsOf(next) as unknown as HTMLElement[][];
      // A table of another shape is drawn again, without its selection.
      delete selection.range;
      return true;
    },
  } as unknown as TableGrid;
  const keyboard = new TableKeyboard(
    grid,
    {
      open: (position: CellPosition) => opened.push(position) > 0,
    } as unknown as CellProjection,
    selection,
    { request() {}, deactivate() {}, menu() {} },
  );
  const tab = (shiftKey = false) => {
    let prevented = false;
    keyboard.keyDown({
      key: "Tab",
      shiftKey,
      target: null,
      preventDefault: () => (prevented = true),
      stopPropagation() {},
    } as unknown as KeyboardEvent);
    assert.equal(prevented, true);
  };
  return { tab, grid, selection, opened };
}

test("Tab over selected cells keeps them selected and moves from where they started", (t) => {
  const block = {
    anchor: { row: 0, column: 0 },
    head: { row: 2, column: 0 },
  };
  const fixture = blockFixture(block, t);
  fixture.tab();
  assert.deepEqual(fixture.selection.range, {
    ...block,
    caret: { row: 0, column: 1 },
  });
  fixture.tab();
  assert.deepEqual(fixture.selection.range?.caret, { row: 0, column: 2 });
  fixture.tab(true);
  assert.deepEqual(fixture.selection.range?.caret, { row: 0, column: 1 });
  assert.deepEqual(fixture.opened, []);
});

test("Shift+Tab over a column from the first header cell adds a row under the same block", (t) => {
  const block = {
    anchor: { row: 0, column: 0 },
    head: { row: 2, column: 0 },
  };
  const fixture = blockFixture(block, t);
  fixture.tab(true);
  assert.equal(fixture.grid.model.rows.length, 4);
  assert.deepEqual(fixture.selection.range, {
    ...block,
    caret: { row: 0, column: 2 },
  });
});

test("after a paste over selected cells, Tab moves from the last cell written", (t) => {
  const block = {
    anchor: { row: 1, column: 0 },
    head: { row: 2, column: 1 },
  };
  const fixture = blockFixture({ ...block, caret: { row: 2, column: 1 } }, t);
  fixture.tab();
  assert.deepEqual(fixture.selection.range, {
    ...block,
    caret: { row: 2, column: 2 },
  });
});

test("Tab from one selected cell opens the next: no block of one cell", (t) => {
  const position = { row: 1, column: 0 };
  const fixture = blockFixture({ anchor: position, head: position }, t);
  fixture.tab();
  assert.deepEqual(fixture.opened, [{ row: 1, column: 1 }]);
});
