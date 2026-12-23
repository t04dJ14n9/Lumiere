import {
  pastedObsidianRows,
  tabularCells,
} from "../../markdown/tables/clipboard-formats";
import { writeCells } from "../../markdown/tables/model";
import type { PasteData } from "../pasteHtml/api";
import { copiedRows, isCurrentCellSession } from "./clipboard";
import type { TableEnvironment } from "./environment";
import type { TableGrid } from "./grid";
import type { CellProjection } from "./projection";

/**
 * A paste into the open cell whose content fills cells rather than goes into
 * that one, as in Obsidian.
 */
export class CellPaste {
  constructor(
    private readonly grid: TableGrid,
    private readonly projection: CellProjection,
    private readonly environment: Pick<TableEnvironment, "convertPaste">,
    /** Whose copies to read back cell for cell (the clipboard's). */
    private readonly copies: object,
  ) {}

  /** Whether the paste is the table's to make rather than the cell's. */
  claims(event: ClipboardEvent): boolean {
    const data = event.clipboardData;
    return (
      !!data && this.isIntoWritableCell(event.target) && this.holdsCells(data)
    );
  }

  private isIntoWritableCell(target: EventTarget | null): boolean {
    const isInOpenCell = !!this.projection.inner?.dom.contains(target as Node);
    return isInOpenCell && !this.grid.outer.state.readOnly;
  }

  /**
   * Rich text is mostly prose, and its cells are only known once it is
   * converted, so it takes a sign of them: a table in the HTML, or plain text
   * that is tabular itself.
   */
  private holdsCells(data: DataTransfer): boolean {
    if (pastedObsidianRows(data.getData("obsidian/table"))) {
      return true;
    }
    const text = data.getData("text/plain");
    const html = clipboardHtml(data);
    if (!html) {
      return fillsSeveralCells(this.cellsIn(text));
    }
    return /<table[\s>]/i.test(html) || tabularCells(text) !== undefined;
  }

  /** Make a claimed paste; false leaves it to the cell. */
  paste(event: ClipboardEvent): boolean {
    if (!this.claims(event)) {
      return false;
    }
    const data = event.clipboardData!;
    const text = data.getData("text/plain");
    const html = clipboardHtml(data);
    const rows = pastedObsidianRows(data.getData("obsidian/table"));
    if (!rows && html) {
      void this.pasteConverted({ html, text });
    } else {
      this.fillFromOpenCell(rows ?? this.cellsIn(text)!);
    }
    return true;
  }

  private cellsIn(text: string, fromHtml = false): string[][] | undefined {
    return copiedRows(this.copies, text) ?? tabularCells(text, fromHtml);
  }

  /** HTML is converted first, and lands only in the cell it was pasted in. */
  private async pasteConverted(data: PasteData): Promise<void> {
    const inner = this.projection.inner!;
    const session = {
      revision: this.projection.sessionRevision,
      active: { ...this.projection.active },
    };
    const converted = await this.environment.convertPaste?.(data);
    if (
      inner !== this.projection.inner ||
      !isCurrentCellSession(this.projection, session) ||
      this.grid.outer.state.readOnly
    ) {
      return;
    }
    const text = converted?.text ?? data.text;
    const rows = this.cellsIn(text, true);
    if (fillsSeveralCells(rows)) {
      this.fillFromOpenCell(rows!);
      return;
    }
    inner.dispatch(inner.state.replaceSelection(rows?.[0]?.[0] ?? text), {
      userEvent: "input.paste",
    });
  }

  /**
   * Write `rows` from the open cell on, adding rows and columns as needed,
   * and open the last cell written.
   */
  private fillFromOpenCell(rows: string[][]): void {
    const anchor = { ...this.projection.active! };
    const last = {
      row: anchor.row + rows.length - 1,
      column: anchor.column + Math.max(...rows.map((row) => row.length)) - 1,
    };
    this.projection.close();
    const range = { anchor, head: anchor };
    this.grid.replace(writeCells(this.grid.model, range, rows));
    this.projection.open(last);
  }
}

function fillsSeveralCells(rows: string[][] | undefined): boolean {
  return !!rows && (rows.length > 1 || rows[0]!.length > 1);
}

/** As in the note's paste, a VS Code editor copy's HTML is only its colours. */
function clipboardHtml(data: DataTransfer): string {
  const html = data.types?.includes("vscode-editor-data")
    ? ""
    : data.getData("text/html");
  return html.trim();
}
