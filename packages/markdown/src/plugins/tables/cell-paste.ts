import {
  cellLine,
  pastedObsidianGrid,
  plainCells,
  tabularGrid,
  type CellGrid,
} from "../../markdown/tables/clipboard-formats";
import { splitTabSeparated } from "../../markdown/tables/tab-separated";
import {
  CELLS_TYPE,
  LINE_TYPE,
  clipboardHtml,
} from "../../markdown/clipboard-html";
import {
  cellText,
  rectangle,
  writeCells,
  type CellPosition,
  type CellRange,
} from "../../markdown/tables/model";
import type { PasteData } from "../pasteHtml/api";
import type { TableEnvironment } from "./environment";
import { sameCell, type TableGrid } from "./grid";
import type { CellProjection } from "./projection";
import type { TableSelection } from "./selection";

interface CellSessionSnapshot {
  revision: number;
  active: Partial<CellPosition>;
}

export function isCurrentCellSession(
  projection: Pick<CellProjection, "sessionRevision" | "active">,
  snapshot: CellSessionSnapshot,
): boolean {
  return (
    snapshot.revision === projection.sessionRevision &&
    snapshot.active.row === projection.active?.row &&
    snapshot.active.column === projection.active?.column
  );
}

/**
 * Pastes into the table, as Obsidian makes them: over the selected cells, or
 * from the open cell on when the content is several cells.
 */
export class CellPaste {
  constructor(
    private readonly grid: TableGrid,
    private readonly projection: CellProjection,
    private readonly selection: TableSelection,
    private readonly environment: Pick<TableEnvironment, "convertPaste">,
  ) {}

  /** Whether a paste into the open cell is the table's to make, not the cell's. */
  claims(event: ClipboardEvent): boolean {
    const data = event.clipboardData;
    const isInOpenCell = !!this.projection.inner?.dom.contains(
      event.target as Node,
    );
    return (
      !!data &&
      isInOpenCell &&
      !this.grid.outer.state.readOnly &&
      (holdsCells(data) || data.types.includes(LINE_TYPE))
    );
  }

  /**
   * A paste event over the selected cells, or a claimed one in the open cell.
   * False leaves it to the cell; on true the caller prevents the default.
   */
  paste(event: ClipboardEvent): boolean {
    const data = event.clipboardData;
    if (!data || !(this.selection.range || this.claims(event))) {
      return false;
    }
    if (this.grid.outer.state.readOnly) {
      return true;
    }
    this.openLoneCell();
    const range = this.selection.range ?? cellRange(this.projection.active!);
    const own = pastedObsidianGrid(data.getData(CELLS_TYPE));
    const markdown = data.getData("text/markdown");
    const html = clipboardHtml(data);
    const text = data.getData("text/plain");
    if (own) {
      this.fill(range, own);
    } else if (this.isLineAtCaret(data)) {
      this.insertLine(text);
    } else if (markdown) {
      this.write(range, markdown);
    } else if (html) {
      void this.pasteConverted(range, { html, text });
    } else {
      this.write(range, text);
    }
    return true;
  }

  /**
   * The menu's Paste, which reads only text. Paste as plain text never reads
   * it as a table: it splits it at tabs and lines.
   */
  pasteText(text: string, range: CellRange, plainText = false): void {
    this.openLoneCell();
    if (!plainText) {
      this.write(range, text);
    } else if (this.selection.range || /[\t\r\n]/.test(text)) {
      this.fill(range, { rows: splitTabSeparated(text) });
    } else {
      this.insert(text);
    }
  }

  /**
   * As in Obsidian there is no block of one cell: over one selected cell, a
   * paste is at the caret the grid holds for it, else over its whole text.
   */
  private openLoneCell(): void {
    const range = this.selection.range;
    if (range && sameCell(range.anchor, range.head)) {
      const at = this.selection.gridCursor;
      this.projection.open(
        range.head,
        at === undefined ? "all" : { anchor: at, head: at },
      );
    }
  }

  /** A copied line goes in as one at a caret, unless it is cells itself. */
  private isLineAtCaret(data: DataTransfer): boolean {
    return (
      !this.selection.range &&
      data.types.includes(LINE_TYPE) &&
      this.projection.inner!.state.selection.main.empty &&
      !tabularGrid(data.getData("text/plain"))
    );
  }

  /** As a line of its own above the caret's, the lines ending at `<br>`. */
  private insertLine(text: string): void {
    const inner = this.projection.inner!;
    const { head } = inner.state.selection.main;
    const { from } = cellLine(inner.state.doc.toString(), head);
    const insert = `${cellText(text)}<br>`;
    inner.dispatch({
      changes: { from, insert },
      selection: { anchor: head + insert.length },
      userEvent: "input.paste",
    });
    inner.focus();
  }

  /** Write text: a table or tabbed text cell for cell, else as Obsidian would. */
  private write(range: CellRange, text: string, fromHtml = false): void {
    if (!text) {
      return;
    }
    const block = this.selection.range;
    const grid = tabularGrid(text, fromHtml);
    if (grid) {
      // A table of one cell pasted at a caret is that cell's text.
      if (!block && grid.rows.length === 1 && grid.rows[0]!.length === 1) {
        this.insert(grid.rows[0]![0]!);
      } else {
        this.fill(range, grid);
      }
      return;
    }
    const area = block && rectangle(block);
    // Converted HTML separates its paragraphs with blank lines.
    const rows = plainCells(
      fromHtml ? text.replace(/\n{2,}/g, "\n") : text,
      area && area.bottom - area.top + 1,
    );
    if (rows) {
      this.fill(range, { rows });
    } else {
      this.insert(text);
    }
  }

  /** Into the open cell, where a line break becomes `<br>` and `|` is escaped. */
  private insert(text: string): void {
    const inner = this.projection.inner!;
    inner.dispatch(inner.state.replaceSelection(text), {
      userEvent: "input.paste",
    });
    inner.focus();
  }

  /**
   * Write cells from the range's first one. The caret goes to the last cell
   * written; selected cells stay selected, and Tab moves from that cell.
   */
  private fill(range: CellRange, { rows, alignment }: CellGrid): void {
    const block = this.selection.range;
    const table = writeCells(this.grid.model, range, rows, alignment);
    // The far corner of the selected cells and the pasted ones together.
    const area = rectangle(range);
    const width = Math.max(...rows.map((cells) => cells.length));
    const last = {
      row: Math.max(area.bottom, area.top + rows.length - 1),
      column: Math.max(area.right, area.left + width - 1),
    };
    if (!block) {
      this.projection.close();
    }
    this.grid.replace(table);
    if (block) {
      // A table that grew was drawn anew, without the selection.
      this.selection.range = { ...block, caret: last };
      this.selection.highlight();
      this.grid.root.focus();
      return;
    }
    this.projection.open(last, 0);
  }

  /** HTML is converted first, and lands only where it was pasted. */
  private async pasteConverted(
    range: CellRange,
    data: PasteData,
  ): Promise<void> {
    const inner = this.projection.inner;
    const block = this.selection.range;
    const session = {
      revision: this.projection.sessionRevision,
      active: { ...this.projection.active },
    };
    const converted = await this.environment.convertPaste?.(data);
    const isSamePlace =
      inner === this.projection.inner &&
      block === this.selection.range &&
      (!inner || isCurrentCellSession(this.projection, session));
    if (isSamePlace && !this.grid.outer.state.readOnly) {
      // The transform leaves no HTML; with it switched off, the text is as is.
      this.write(range, converted?.text ?? data.text, converted?.html === "");
    }
  }
}

const cellRange = (position: CellPosition): CellRange => ({
  anchor: { ...position },
  head: { ...position },
});

/**
 * Rich text is mostly prose, and its cells are only known once it is
 * converted, so it takes a sign of them: a table in the HTML, or text that is
 * tabular itself.
 */
function holdsCells(data: DataTransfer): boolean {
  if (pastedObsidianGrid(data.getData(CELLS_TYPE))) {
    return true;
  }
  const text = data.getData("text/markdown") || data.getData("text/plain");
  return (
    /<table[\s>]/i.test(clipboardHtml(data)) || tabularGrid(text) !== undefined
  );
}
