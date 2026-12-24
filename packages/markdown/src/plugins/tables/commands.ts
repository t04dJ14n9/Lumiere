import {
  rectangle,
  type CellPosition,
  type CellRange,
} from "../../markdown/tables/model";
import type { Axis, TableOperation } from "../../markdown/tables/operations";
import type { EditorState, TransactionSpec } from "@codemirror/state";

/** The table Insert Table adds: two empty columns, as Obsidian's. */
const NEW_TABLE = "|     |     |\n| --- | --- |\n|     |     |";

/**
 * Insert Table, as in Obsidian: a new table after the line the selection
 * starts on, a blank line between them unless that line is empty, and the
 * caret at its start.
 */
export function insertTable(state: EditorState): TransactionSpec {
  const line = state.doc.lineAt(state.selection.main.from);
  const before = line.length ? "\n\n" : "\n";
  return {
    changes: { from: line.to, insert: `${before}${NEW_TABLE}\n` },
    selection: { anchor: line.to + before.length },
    userEvent: "input",
  };
}

/**
 * What Delete, Backspace and Cut remove from a grid selection, as in Obsidian:
 * the rows of a selection across every column, or the columns of one down
 * every row (the whole table when both, as its rows). `back` puts the focus on
 * the line before the removed ones. Rows taken from the top or the bottom
 * instead leave an empty line beside the table (`edge`: -1 above, 1 below).
 * Undefined for a block, which is emptied.
 */
export function lineRemoval(
  table: { rows: readonly unknown[]; alignments: readonly unknown[] },
  range: CellRange,
  back: boolean,
):
  | { operation: TableOperation; focus: CellPosition; edge?: -1 | 1 }
  | undefined {
  const { top, bottom, left, right } = rectangle(range);
  const step = back ? 1 : 0;
  if (left === 0 && right === table.alignments.length - 1) {
    const edge = emptiedEdge(top, bottom, table.rows.length);
    return {
      operation: { type: "delete", axis: "row", from: top, to: bottom },
      focus: { row: top - step, column: range.head.column },
      ...(edge && { edge }),
    };
  }
  if (top === 0 && bottom === table.rows.length - 1) {
    return {
      operation: { type: "delete", axis: "column", from: left, to: right },
      focus: { row: range.head.row, column: left - step },
    };
  }
  return undefined;
}

/** The end of the table that rows `top` to `bottom` leave bare, if one. */
function emptiedEdge(
  top: number,
  bottom: number,
  rows: number,
): -1 | 1 | undefined {
  const isFirst = top === 0;
  const isLast = bottom === rows - 1;
  if (isFirst === isLast) {
    return undefined;
  }
  return isFirst ? -1 : 1;
}

/** A handle drag's move: one row or column to `destination`. */
export function moveOperation(
  axis: Axis,
  index: number,
  destination: number,
): TableOperation {
  return { type: "move", axis, from: index, to: index, destination };
}

/**
 * The operation a `Table: …` command applies to the selected cells (or the
 * open cell): every selected row or column, as the context menu does.
 */
export function tableOperation(
  id: string,
  target: CellPosition | CellRange,
): TableOperation | undefined {
  const range = "anchor" in target ? target : { anchor: target, head: target };
  const area = rectangle(range);
  if (id === "delete-table") {
    return { type: "delete-table" };
  }
  const alignment = alignmentOperation(id, area.left, area.right);
  if (alignment) {
    return alignment;
  }
  if (id === "sort-ascending" || id === "sort-descending") {
    return {
      type: "sort",
      column: range.head.column,
      direction: id === "sort-ascending" ? "ascending" : "descending",
    };
  }
  const axis = id.includes("row") ? "row" : "column";
  return axis === "row"
    ? lineOperation(id, axis, { from: area.top, to: area.bottom })
    : lineOperation(id, axis, { from: area.left, to: area.right });
}

/** Insert beside, delete, duplicate or move the rows or columns `from`…`to`. */
function lineOperation(
  id: string,
  axis: "row" | "column",
  { from, to }: { from: number; to: number },
): TableOperation | undefined {
  if (id.startsWith("insert-")) {
    const after = id.endsWith("below") || id.endsWith("right");
    // As in Obsidian, a new column is aligned as the one it is added beside.
    return {
      type: "insert",
      axis,
      index: after ? to + 1 : from,
      ...(axis === "column" && { alignAs: after ? to : from }),
    };
  }
  if (id.startsWith("delete-") || id.startsWith("duplicate-")) {
    const type = id.startsWith("delete-") ? "delete" : "duplicate";
    return { type, axis, from, to };
  }
  if (id.startsWith("move-")) {
    const back = id.endsWith("up") || id.endsWith("left");
    return {
      type: "move",
      axis,
      from,
      to,
      destination: Math.max(0, from + (back ? -1 : 1)),
    };
  }
  return undefined;
}

function alignmentOperation(
  id: string,
  from: number,
  to: number,
): TableOperation | undefined {
  if (id.startsWith("align-")) {
    const alignment = id.slice(6);
    if (alignment === "default") {
      return { type: "align", from, to, alignment: null };
    }
    if (
      alignment === "left" ||
      alignment === "center" ||
      alignment === "right"
    ) {
      return { type: "align", from, to, alignment };
    }
  }
  return undefined;
}
