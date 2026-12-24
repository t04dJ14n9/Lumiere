import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { parseTable, type CellPosition } from "../../markdown/tables/model";
import { TableController } from "./controller";
import type { CellSelection } from "./cell-editor";
import { TableGrid } from "./grid";

/** A controller over `source` in `note`, without DOM, recording the cells it opens. */
function controllerOver(source: string, note = source) {
  let state = EditorState.create({ doc: note });
  const outer = {
    get state() {
      return state;
    },
    dispatch(spec: TransactionSpec) {
      state = state.update(spec).state;
    },
    focus() {},
  } as unknown as EditorView;
  const grid = Object.assign(Object.create(TableGrid.prototype), {
    outer,
    model: parseTable(source)!,
    block: { source },
    root: { isConnected: true, ownerDocument: {} },
    start: () => note.indexOf(source),
    commandGroup: () => "table-test",
    refresh() {},
    render() {},
  }) as TableGrid;
  const opened: { position: CellPosition; selection?: CellSelection }[] = [];
  const controller = Object.create(TableController.prototype);
  Object.assign(controller, {
    grid,
    events: new AbortController(),
    selected: { drag: { cancel() {} }, highlight() {} },
    toolbar: { close() {} },
    handles: { cancel() {}, refresh() {} },
    columnResize: { remap() {}, refresh() {} },
    projection: {
      close() {},
      update() {},
      open(position: CellPosition, selection?: CellSelection) {
        opened.push({
          position,
          ...(selection !== undefined && { selection }),
        });
        return true;
      },
    },
  });
  return { controller: controller as TableController, outer, opened };
}

test("after removing a middle row the neighbouring cell opens with the caret at its start", () => {
  const source = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |";
  const { controller, outer, opened } = controllerOver(source);
  void controller.execute(
    { type: "delete", axis: "row", from: 2, to: 2 },
    { row: 2, column: 1 },
  );
  const written = outer.state.doc.toString();
  controller.update({ source: written, from: 0 } as never, outer);
  assert.deepEqual(opened, [{ position: { row: 2, column: 1 }, selection: 0 }]);
});

test("deleting a table leaves no line of indentation, but keeps a list marker", () => {
  const source = "| a |\n  | --- |\n  | 1 |";
  for (const [before, left] of [
    ["- item\n\n  ", "- item\n\n"],
    ["- ", "- "],
  ] as const) {
    const note = `${before}${source}\nafter`;
    const { controller, outer } = controllerOver(source, note);
    void controller.execute({ type: "delete-table" }, { row: 0, column: 0 });
    assert.equal(outer.state.doc.toString(), `${left}\nafter`);
    assert.equal(outer.state.selection.main.head, left.length);
  }
});

test("Delete over the first or last row leaves an empty line there, the caret on it", () => {
  const source = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  const removeRow = (row: number) => {
    const { controller, outer, opened } = controllerOver(source);
    const range = {
      anchor: { row, column: 0 },
      head: { row, column: 1 },
    };
    assert.equal(controller["removeLines"](range, false), true);
    assert.deepEqual(opened, []);
    return [outer.state.doc.toString(), outer.state.selection.main.head];
  };
  assert.deepEqual(removeRow(0), ["\n| 1   | 2   |\n| --- | --- |", 0]);
  const top = "| a   | b   |\n| --- | --- |\n";
  assert.deepEqual(removeRow(1), [top, top.length]);
});
