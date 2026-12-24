import { editGroup } from "../document/api";
import type { Command } from "@codemirror/view";
import { operateTable } from "../../markdown/tables/operations";
import {
  rectangle,
  type CellPosition,
  type CellRange,
} from "../../markdown/tables/model";
import {
  arrowKeys,
  arrowStep,
  type ArrowKey,
  type CellStep,
} from "./navigation";
import { tableSelectionChanges } from "./state";
import { sameCell, type TableGrid } from "./grid";
import type { CellSelection } from "./cell-editor";
import type { CellProjection } from "./projection";
import type { TableSelection } from "./selection";

interface KeyboardActions {
  request(position: CellPosition | undefined): void;
  deactivate(): void;
  menu(position: CellPosition, point: { x: number; y: number }): void;
}

/**
 * A button or field in a cell's rendered content (an image's zoom and Inspect
 * buttons): its keys are its own. Space and Enter press it; they must not
 * open the selected cell and type into it.
 */
function isRenderedCellControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(".table-cell-content") !== null &&
    target.closest("button, input, select, textarea") !== null
  );
}

/** Routes grid keys and cell-boundary movement; ordinary typing stays in the cell. */
export class TableKeyboard {
  private entryColumn = 0;
  constructor(
    private readonly grid: TableGrid,
    private readonly projection: CellProjection,
    private readonly selection: TableSelection,
    private readonly actions: KeyboardActions,
  ) {}

  keyDown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      isRenderedCellControl(event.target)
    ) {
      return;
    }
    const gridSelected = !!this.selection.range && !this.projection.inner;
    if (this.routeGridKey(event, gridSelected)) {
      return;
    }
    if (
      event.key === "ContextMenu" ||
      (event.key === "F10" && event.shiftKey)
    ) {
      this.openMenu(event);
      return;
    }
    if (!this.projection.inner && isUndoShortcut(event)) {
      // Capture-phase history keys usually own this; keep stopPropagation when
      // the grid handles it so VS Code's webview forwarder cannot double-fire.
      event.preventDefault();
      event.stopPropagation();
      this.projection.hostAction(event.shiftKey ? "redo" : "undo");
    }
  }

  private routeGridKey(event: KeyboardEvent, gridSelected: boolean): boolean {
    if (!gridSelected) {
      return false;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      this.selection.selectAll();
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (isGridArrow(event)) {
      const rtl = getComputedStyle(this.grid.root).direction === "rtl";
      this.arrow(arrowStep(event.key as ArrowKey, rtl), event.shiftKey);
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (isTab(event)) {
      this.tabFromSelection(event.shiftKey ? -1 : 1);
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    return this.enterSelectedCell(event);
  }

  private enterSelectedCell(event: KeyboardEvent): boolean {
    const range = this.selection.range;
    if (
      !range ||
      !sameCell(range.anchor, range.head) ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      (event.key !== "Enter" && Array.from(event.key).length !== 1)
    ) {
      return false;
    }
    this.openGridCell(range.head);
    const inner = this.projection.inner;
    if (!inner) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    // Focus alone loses the grid's initiating key. Let the cell's keymap
    // (including Vim) claim it before supplying synthetic text input.
    const unhandled = inner.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", event),
    );
    if (unhandled && event.key !== "Enter") {
      inner.dispatch(inner.state.replaceSelection(event.key), {
        userEvent: "input.type",
        scrollIntoView: true,
      });
    }
    return true;
  }

  private openGridCell(position: CellPosition): boolean {
    const length =
      this.grid.model.rows[position.row]![position.column]!.text.length;
    // Source edits can shorten a cell while its saved grid caret survives.
    const offset = Math.max(
      0,
      Math.min(this.selection.gridCursor ?? length, length),
    );
    return this.openOrSelect(position, offset);
  }

  /**
   * Open the cell at `position`. In a read-only note none opens: the cell
   * is selected in the grid instead, with the focus on the grid, so the
   * keys go on moving through the table, and a cell left open from before
   * the note turned read-only does not take the focus with it as it closes.
   * The context menu takes its target cell the same way.
   */
  openOrSelect(position: CellPosition, selection?: CellSelection): boolean {
    if (this.projection.open(position, selection)) {
      return true;
    }
    if (!this.grid.outer.state.readOnly) {
      return false;
    }
    this.selection.select({ anchor: position, head: position });
    this.grid.root.focus();
    return true;
  }

  private openMenu(event: KeyboardEvent): void {
    const position = this.selection.range?.head ?? this.projection.active;
    if (!position) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds =
      this.grid.cells[position.row]![position.column]!.getBoundingClientRect();
    this.actions.menu(position, { x: bounds.left, y: bounds.bottom });
  }

  /** Tab, Shift+Tab and Enter in the open cell. */
  move(rowStep: number, columnStep: number): boolean {
    if (!this.projection.active || this.projection.inner?.composing) {
      return false;
    }
    return this.step(this.projection.active, {
      row: rowStep,
      column: columnStep,
    });
  }

  /**
   * Tab over selected cells, as in Obsidian: from the cell the selection
   * started at, or the one a paste over it left the caret in. A block stays
   * selected on the same rows and columns; only that cell moves on.
   */
  private tabFromSelection(columnStep: -1 | 1): void {
    const range = this.selection.range!;
    const from = range.caret ?? range.anchor;
    const step = { row: 0, column: columnStep };
    // There is no block of one cell: Tab opens the next one.
    if (sameCell(range.anchor, range.head)) {
      this.step(from, step);
      return;
    }
    const target = this.cellAfter(from, step);
    const row = Math.max(0, target.row);
    if (!this.grid.model.rows[target.row] && !this.addRow(row)) {
      return;
    }
    // A new row draws the table again, without the selection.
    const caret = { row, column: target.column };
    this.selection.range = { ...range, caret };
    this.selection.highlight();
    this.grid.root.focus();
    this.grid.cells[row]![caret.column]!.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }

  private step(from: CellPosition, step: CellStep): boolean {
    const target = this.cellAfter(from, step);
    if (target.row >= 0 && target.row < this.grid.model.rows.length) {
      return this.openOrSelect(target, "all");
    }
    // The new row's cell opens once drawn.
    const row = Math.max(0, target.row);
    this.actions.request({ row, column: target.column });
    const written = this.addRow(row);
    if (!written) {
      this.actions.request(undefined);
    }
    return written;
  }

  /** The cell a step reaches, wrapping at a row's ends. */
  private cellAfter(from: CellPosition, step: CellStep): CellPosition {
    return wrapCell(
      { row: from.row + step.row, column: from.column + step.column },
      this.grid.model.alignments.length,
    );
  }

  /**
   * Past either end of the table, a new empty row, as in Obsidian: Shift+Tab
   * in the first header cell makes it the header.
   */
  private addRow(index: number): boolean {
    return this.grid.replace(
      operateTable(this.grid.model, { type: "insert", axis: "row", index }),
    );
  }

  arrow(step: CellStep, extend: boolean): boolean {
    const range = this.selection.range;
    // A read-only note's one selected cell stands for the open cell it
    // cannot have: the arrows move it, rather than open it.
    const movesSelectedCell =
      range &&
      this.grid.outer.state.readOnly &&
      sameCell(range.anchor, range.head);
    if (range && !extend && !movesSelectedCell) {
      return this.collapseSelection(range, step);
    }
    const current = range?.head ?? this.projection.active;
    if (!current) {
      return false;
    }
    const target = {
      row: current.row + step.row,
      column: current.column + step.column,
    };
    if (extend) {
      return this.extendSelection(current, target);
    }
    const wrapped = wrapCell(target, this.grid.model.alignments.length);
    const cell = this.grid.model.rows[wrapped.row]?.[wrapped.column];
    if (cell) {
      return this.openOrSelect(wrapped, step.column < 0 ? undefined : 0);
    }
    this.leave(wrapped.row < 0 ? -1 : 1);
    return true;
  }

  private collapseSelection(range: CellRange, step: CellStep): boolean {
    const area = rectangle(range);
    const before = step.row < 0 || step.column < 0;
    const target = {
      row: before ? area.top : area.bottom,
      column: before ? area.left : area.right,
    };
    this.selection.gridCursor = before
      ? 0
      : this.grid.model.rows[target.row]![target.column]!.text.length;
    if (!sameCell(range.anchor, range.head)) {
      // Collapse in grid mode so the next Shift arrow extends cells rather
      // than selecting text inside a newly opened cell editor.
      this.selection.select({ anchor: target, head: target });
      this.grid.root.focus();
      return true;
    }
    return this.openGridCell(target);
  }

  private extendSelection(
    current: CellPosition,
    target: CellPosition,
  ): boolean {
    if (!this.grid.model.rows[target.row]?.[target.column]) {
      return true;
    }
    const anchor = this.selection.range?.anchor ?? current;
    if (sameCell(anchor, target)) {
      return this.openGridCell(target);
    }
    if (!this.selection.range) {
      const head = this.projection.inner?.state.selection.main.head;
      if (head === undefined) {
        delete this.selection.gridCursor;
      } else {
        this.selection.gridCursor = head;
      }
    }
    this.selection.select({ anchor, head: target });
    this.grid.root.focus();
    this.grid.cells[target.row]![target.column]!.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    return true;
  }

  leave(direction: -1 | 1): void {
    const outer = this.grid.outer;
    const doc = outer.state.doc;
    const edge =
      this.grid.start() + (direction > 0 ? this.grid.block.source.length : 0);
    const adjacent = doc.lineAt(edge).number + direction;
    this.release();
    if (adjacent >= 1 && adjacent <= doc.lines) {
      outer.dispatch({
        selection: { anchor: doc.line(adjacent).from },
        scrollIntoView: true,
      });
    } else if (!outer.state.readOnly) {
      // Keep newly typed prose separate from the table's Markdown rows.
      outer.dispatch({
        changes: { from: edge, insert: "\n\n" },
        selection: { anchor: edge + (direction > 0 ? 2 : 0) },
        annotations: editGroup.of(this.grid.commandGroup()),
        scrollIntoView: true,
      });
    }
    this.selection.highlight();
    outer.state.facet(tableSelectionChanges)(false);
    outer.focus();
  }

  /** Leave the grid, remembering the column for the way back in. */
  private release(): void {
    this.entryColumn =
      this.projection.active?.column ?? this.selection.range?.head.column ?? 0;
    this.projection.close();
    delete this.selection.range;
    this.actions.deactivate();
  }

  /**
   * Leave the table for a motion through the note (see `noteMotionKeys`). One
   * that ends at the caret inside the table, at the note's start or end, opens
   * the corner cell there.
   */
  leaveFor(direction: -1 | 1, command: Command): boolean {
    const outer = this.grid.outer;
    const from = this.grid.start();
    const to = from + this.grid.block.source.length;
    this.release();
    this.selection.highlight();
    outer.focus();
    outer.dispatch({ selection: { anchor: direction < 0 ? from : to } });
    command(outer);
    const { head, empty } = outer.state.selection.main;
    if (empty && head >= from && head <= to) {
      this.enterCorner(direction < 0 ? 1 : -1);
    } else {
      outer.state.facet(tableSelectionChanges)(!empty);
    }
    return true;
  }

  /** Open the first or last row's cell; false when none opens. */
  enter(direction: -1 | 1): boolean {
    return this.projection.open(
      {
        row: direction < 0 ? this.grid.model.rows.length - 1 : 0,
        column: Math.min(
          this.entryColumn,
          this.grid.model.alignments.length - 1,
        ),
      },
      direction < 0 ? "all" : 0,
    );
  }

  /** Open the first cell at its start, or (-1) the last cell at its end. */
  enterCorner(direction: -1 | 1): boolean {
    const { rows, alignments } = this.grid.model;
    const position =
      direction < 0
        ? { row: rows.length - 1, column: alignments.length - 1 }
        : { row: 0, column: 0 };
    const text = rows[position.row]![position.column]!.text;
    return this.projection.open(position, direction < 0 ? text.length : 0);
  }
}

function isGridArrow(event: KeyboardEvent): boolean {
  return (
    arrowKeys.includes(event.key as ArrowKey) &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey
  );
}

function isTab(event: KeyboardEvent): boolean {
  return (
    event.key === "Tab" && !event.altKey && !event.metaKey && !event.ctrlKey
  );
}

export function wrapCell(
  position: CellPosition,
  columns: number,
): CellPosition {
  if (position.column >= columns) {
    return { row: position.row + 1, column: 0 };
  }
  if (position.column < 0) {
    return { row: position.row - 1, column: columns - 1 };
  }
  return position;
}

function isUndoShortcut(event: KeyboardEvent): boolean {
  return (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z";
}
