import type { EditorView } from "@codemirror/view";
import {
  cellAtOffset,
  cellForSourceOffset,
  type CellPosition,
  type CellRange,
} from "../../markdown/tables/model";
import { parsedTable } from "../../markdown/tables/parsed";
import {
  operateTable,
  type TableOperation,
} from "../../markdown/tables/operations";
import { difference } from "../../shared/document/wire";
import type { RenderBlock } from "../livePreview/api";
import type { TableEnvironment } from "./environment";
import { TableGrid } from "./grid";
import { CellProjection } from "./projection";
import { TableSelection } from "./selection";
import { TableKeyboard } from "./keyboard";
import { TableClipboard } from "./clipboard";
import { bindTableEvents } from "./table-events";
import { TableToolbar } from "./toolbar";
import { TableHandles } from "./handles";
import { ColumnResize } from "./column-resize";
import { activeTables, tableSelectionChanges } from "./state";
import { TableStickyHScroll } from "./sticky-hscroll";
import { bindTableFocus } from "./focus-lifetime";
import { followDiagonalWheel } from "./diagonal-wheel";
import { withShownText } from "./sort-keys";
import { lineRemoval, moveOperation } from "./commands";

/** Wires table interactions and reconciles snapshots from the outer document. */
export class TableController {
  private readonly grid: TableGrid;
  private readonly projection: CellProjection;
  private selected!: TableSelection;
  private keyboard!: TableKeyboard;
  clipboard!: TableClipboard;
  private toolbar!: TableToolbar;
  private readonly handles: TableHandles;
  private readonly columnResize: ColumnResize;
  private readonly sticky: TableStickyHScroll;
  private readonly events = new AbortController();
  private requested?: CellPosition | undefined;

  constructor(
    root: HTMLElement,
    outer: EditorView,
    block: RenderBlock,
    environment: TableEnvironment,
  ) {
    this.grid = new TableGrid(root, outer, block, environment);
    this.projection = this.createProjection(environment);
    const wired = this.wireCollaborators(environment);
    this.selected = wired.selected;
    this.clipboard = wired.clipboard;
    this.clipboard.removeLines = (range, back) => this.removeLines(range, back);
    this.toolbar = wired.toolbar;
    this.keyboard = wired.keyboard;
    bindTableEvents({
      grid: this.grid,
      signal: this.events.signal,
      clear: () => this.clearActiveTable(),
      ...wired,
    });
    followDiagonalWheel(
      this.grid.scroll,
      () => this.grid.outer.scrollDOM,
      this.events.signal,
    );
    bindTableFocus({
      root,
      contentDOM: outer.contentDOM,
      signal: this.events.signal,
      clear: () => this.clearActiveTable(),
    });
    this.grid.wrapper.append(this.toolbar.controls());
    this.grid.render();
    this.handles = this.createHandles();
    this.handles.refresh();
    this.columnResize = new ColumnResize(
      this.grid.root,
      this.grid.table,
      this.grid.scroll,
    );
    this.sticky = new TableStickyHScroll(this.grid.scroll, outer.scrollDOM);
  }

  private wireCollaborators(environment: TableEnvironment) {
    const selected = new TableSelection(
      this.grid,
      this.projection,
      {
        activate: () => activeTables.set(this.grid.outer, this),
        setHandle: (position) => this.handles.setActive(position),
      },
      environment.position,
    );
    const clipboard = new TableClipboard(
      this.grid,
      this.projection,
      selected,
      environment,
    );
    const request = (position: CellPosition | undefined) =>
      void (this.requested = position);
    const toolbar = new TableToolbar(
      this.grid,
      {
        range: () => this.selected.range,
        active: () => this.projection.active,
        // The keyboard is wired after the toolbar; this runs later.
        open: (position) => this.keyboard.openOrSelect(position),
        request,
        execute: (operation, focus) => this.execute(operation, focus),
        selectAll: () => this.selected.selectAll(),
      },
      clipboard,
      environment.openMenu,
    );
    const keyboard = new TableKeyboard(this.grid, this.projection, selected, {
      request,
      deactivate: () => activeTables.delete(this.grid.outer),
      menu: (position, point) => this.toolbar.showMenu(position, point),
    });
    return { selected, clipboard, toolbar, keyboard };
  }

  private createProjection(environment: TableEnvironment): CellProjection {
    return new CellProjection(this.grid, environment, {
      activate: (position) => {
        delete this.selected.range;
        this.handles.setActive(position);
        activeTables.set(this.grid.outer, this);
      },
      highlight: () => this.selected.highlight(),
      move: (row, column) => this.keyboard.move(row, column),
      arrow: (step, extend) => this.keyboard.arrow(step, extend),
      paste: (event) => this.clipboard.pasting.paste(event),
      noteMotion: (step, command) => this.keyboard.leaveFor(step, command),
    });
  }

  get editor(): EditorView | undefined {
    return this.projection.inner;
  }
  get active(): CellPosition | undefined {
    return this.projection.active;
  }
  get range(): CellRange | undefined {
    return this.selected.range;
  }
  set range(range: CellRange | undefined) {
    this.selected.range = range;
  }
  close(): void {
    this.projection.close();
  }

  bounds(): { from: number; to: number } {
    const from = this.grid.start();
    return { from, to: from + this.grid.block.source.length };
  }

  enter(direction: -1 | 1): boolean {
    return this.keyboard.enter(direction);
  }
  enterCorner(direction: -1 | 1): boolean {
    return this.keyboard.enterCorner(direction);
  }
  enterSourcePosition(head: number): boolean {
    if (this.active || this.range || !this.grid.root.isConnected) {
      return false;
    }
    const target = cellForSourceOffset(
      this.grid.model,
      head - this.grid.start(),
    );
    if (!target) {
      return false;
    }
    return this.projection.open(target.position, target.offset);
  }
  highlight(): void {
    this.selected.highlight();
  }
  selection(): { from: number; to: number } | undefined {
    return this.selected.sourceRange();
  }

  private createHandles(): TableHandles {
    return new TableHandles(
      this.grid.root,
      this.grid.table,
      {
        vertical: this.grid.outer.scrollDOM,
        horizontal: this.grid.scroll,
      },
      {
        select: (axis, index) => this.selected.selectAxis(axis, index),
        move: (axis, from, to) => {
          const op = moveOperation(axis, from, to);
          const written = this.columnResize.remapFor(op, () =>
            this.grid.replace(operateTable(this.grid.model, op)),
          );
          if (written) {
            this.selected.selectAxis(axis, to);
          }
        },
        menu: (axis, index, point) => {
          this.selected.selectAxis(axis, index, false);
          this.toolbar.showMenu(this.selected.range!.head, point, axis);
        },
      },
    );
  }

  update(block: RenderBlock, outer: EditorView, force = false): void {
    if (this.canSkipUpdate(block, outer, force)) {
      this.grid.block = block;
      return;
    }
    const activeEl = this.grid.root.ownerDocument.activeElement;
    const keepFocus = Boolean(
      this.editor?.hasFocus || this.editor?.dom.contains(activeEl),
    );
    if (block.source !== this.grid.block.source) {
      this.handles.cancel();
      this.selected.drag.cancel();
      this.toolbar.close();
    }
    this.grid.outer = outer;
    const model = parsedTable(block.source);
    if (!model) {
      return;
    }
    const previousModel = this.grid.model;
    const shapeChanged =
      model.rows.length !== previousModel.rows.length ||
      model.alignments.length !== previousModel.alignments.length;
    const moved = shapeChanged
      ? this.relocatedCell(model, block.source)
      : undefined;
    this.grid.block = block;
    this.grid.model = model;
    this.refreshCells(shapeChanged, moved, previousModel, force);
    this.projection.update();
    if (this.requested) {
      const next = this.requested;
      delete this.requested;
      this.projection.open(next, 0);
    } else if (keepFocus) {
      this.projection.retainFocus();
    }
    this.highlight();
    this.handles.refresh();
    this.columnResize.refresh();
  }

  private canSkipUpdate(b: RenderBlock, outer: EditorView, force: boolean) {
    return (
      !force &&
      b.source === this.grid.block.source &&
      outer === this.grid.outer &&
      !this.requested &&
      !b.source.includes("[^") &&
      !b.source.includes("^[")
    );
  }

  private relocatedCell(
    model: typeof this.grid.model,
    next: string,
  ): CellPosition | undefined {
    if (!this.active || this.requested) {
      return undefined;
    }
    const prev = this.grid.model.rows[this.active.row]![this.active.column]!;
    const mapped = difference(this.grid.block.source, next).mapPos(
      prev.from,
      1,
    );
    return (
      cellAtOffset(model, mapped) ??
      (this.editor
        ? {
            row: Math.min(this.active.row, model.rows.length - 1),
            column: Math.min(this.active.column, model.alignments.length - 1),
          }
        : undefined)
    );
  }

  private refreshCells(
    shapeChanged: boolean,
    moved: CellPosition | undefined,
    previousModel: typeof this.grid.model,
    force: boolean,
  ): void {
    if (!shapeChanged) {
      this.grid.refresh(this.active, previousModel, force);
      return;
    }
    delete this.selected.range;
    if (force) {
      // Rendering itself changed (render/changed): keep no cell's old one.
      this.grid.disposeContent();
    }
    if (moved && this.editor && this.active) {
      this.projection.relocate(moved);
    } else {
      this.close();
      this.grid.render();
    }
  }

  private clearActiveTable(notify = true): void {
    if (activeTables.get(this.grid.outer) === this) {
      activeTables.delete(this.grid.outer);
      this.close();
      delete this.selected.range;
      this.highlight();
      if (notify) {
        this.grid.outer.state.facet(tableSelectionChanges)(false);
      }
    }
  }

  suspend(releaseActive = false): void {
    this.handles.cancel();
    this.selected.drag.cancel();
    this.toolbar.close();
    // The active table's cell editor stays alive while CodeMirror unmounts
    // the widget past the viewport, so scrolling does not rebuild cell
    // Markdown on the way by. Real teardown passes releaseActive.
    if (!releaseActive && activeTables.get(this.grid.outer) === this) {
      return;
    }
    this.grid.root.classList.remove("has-focus");
    delete this.requested;
    this.close();
    delete this.selected.range;
    this.highlight();
    this.clearActiveTable(false);
  }

  private removeLines(range: CellRange, back: boolean): boolean {
    const removal = lineRemoval(this.grid.model, range, back);
    if (removal?.edge) {
      this.removeEdgeRows(removal.operation, removal.edge);
    } else if (removal) {
      void this.execute(removal.operation, removal.focus);
    }
    return !!removal;
  }

  /**
   * Rows removed from the top or the bottom leave an empty line there, outside
   * the table, with the caret on it, as in Obsidian.
   */
  private removeEdgeRows(operation: TableOperation, edge: -1 | 1): void {
    const table = operateTable(this.grid.model, operation);
    this.close();
    delete this.selected.range;
    if (this.grid.replaceBesideLine(table, edge)) {
      this.leaveTable();
    }
  }

  execute(
    operation: TableOperation,
    focus: CellPosition,
  ): void | Promise<void> {
    if (operation.type !== "sort") {
      return this.write(operation, focus);
    }
    return withShownText(this.grid, operation).then((sort) => {
      if (sort && !this.events.signal.aborted) {
        this.write(sort, focus);
      }
    });
  }

  private write(operation: TableOperation, focus: CellPosition): void {
    const table = operateTable(this.grid.model, operation);
    if (this.grid.sourceFor(table) === this.grid.block.source) {
      (this.editor ?? this.grid.outer).focus();
      return;
    }
    // A palette command can reach a table that has scrolled out of view; a
    // sort renders its keys first, and the note may turn read-only meanwhile.
    const from = this.grid.locate();
    if (from === undefined || this.grid.outer.state.readOnly) {
      return;
    }
    const next = parsedTable(table);
    this.close();
    delete this.selected.range;
    this.requested = next
      ? {
          row: Math.max(0, Math.min(focus.row, next.rows.length - 1)),
          column: Math.max(
            0,
            Math.min(focus.column, next.alignments.length - 1),
          ),
        }
      : undefined;
    this.columnResize.remap(operation);
    this.grid.replace(table);
    if (!next) {
      this.leaveTable();
    }
  }

  /** The table is gone, or left for the line beside it: the note takes over. */
  private leaveTable(): void {
    const outer = this.grid.outer;
    activeTables.delete(outer);
    outer.state.facet(tableSelectionChanges)(false);
    outer.focus();
  }

  destroy(): void {
    this.suspend(true);
    this.selected.drag.destroy();
    this.handles.destroy();
    this.columnResize.destroy();
    this.sticky.destroy();
    this.events.abort();
    this.projection.cellEditor?.destroy();
    this.grid.disposeContent();
  }
}
