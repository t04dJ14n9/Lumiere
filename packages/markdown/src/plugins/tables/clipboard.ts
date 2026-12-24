import {
  blockFlavours,
  cellFlavours,
  shownCellText,
  type Flavours,
} from "../../markdown/tables/clipboard-formats";
import {
  rangeTexts,
  rectangle,
  writeCells,
  type CellRange,
} from "../../markdown/tables/model";

import type { TableGrid } from "./grid";
import type { CellProjection } from "./projection";
import { sameCell } from "./grid";
import type { TableSelection } from "./selection";
import type { TableEnvironment } from "./environment";
import { CellPaste, isCurrentCellSession } from "./cell-paste";
import { t } from "@workshop/l10n";

/** Clipboard and formatting operations over cell text or a rectangular range. */
export class TableClipboard {
  readonly pasting: CellPaste;
  /** Cut removes whole rows or columns; false leaves them to be emptied. */
  removeLines?: (range: CellRange, back: boolean) => boolean;

  constructor(
    private readonly grid: TableGrid,
    private readonly projection: CellProjection,
    private readonly selection: TableSelection,
    private readonly environment: Pick<
      TableEnvironment,
      | "copy"
      | "browserCopy"
      | "cellHtml"
      | "convertPaste"
      | "paste"
      | "wrap"
      | "toggleFormatting"
      | "clearFormatting"
      | "canFormat"
    >,
  ) {
    this.pasting = new CellPaste(grid, projection, selection, environment);
  }

  get canFormat(): boolean {
    return this.environment.canFormat;
  }

  /** A read-only note's table is copied from, never written to. */
  private get isReadOnly(): boolean {
    return this.grid.outer.state.readOnly;
  }

  keyDown(event: KeyboardEvent): void {
    const range = this.selection.range;
    const key = event.key.toLowerCase();
    if (
      !range ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      !(event.metaKey || event.ctrlKey) ||
      (key !== "c" && key !== "x")
    ) {
      return;
    }
    // Claim the key so VS Code's forwarding does not copy a second time.
    event.preventDefault();
    event.stopPropagation();
    void this.copyFromMenu(range, key === "x");
  }

  /** A copy or cut event while cells are selected: every flavour, from here. */
  copy(event: ClipboardEvent, cut: boolean): void {
    const range = this.selection.range;
    if (!range || !event.clipboardData) {
      return;
    }
    event.preventDefault();
    for (const [type, value] of this.flavours(range)) {
      event.clipboardData.setData(type, value);
    }
    if (cut) {
      this.remove(range, true);
    }
  }

  /** As in Obsidian there is no table of one cell: it copies as its text. */
  private flavours(range: CellRange): Flavours {
    const render = this.environment.cellHtml;
    return sameCell(range.anchor, range.head)
      ? cellFlavours(rangeTexts(this.grid.model, range)[0]![0]!, render)
      : blockFlavours(this.grid.model, range, render);
  }

  /**
   * What Cut, Backspace (`back`) and Delete take from selected cells: whole
   * rows or columns, else their text, with the caret left in the block's
   * first cell (Delete: its last).
   */
  remove(range: CellRange, back: boolean): void {
    if (this.isReadOnly || this.removeLines?.(range, back)) {
      return;
    }
    this.clearCells(range);
    const { top, left, bottom, right } = rectangle(range);
    this.projection.open(
      back ? { row: top, column: left } : { row: bottom, column: right },
      0,
    );
  }

  /**
   * Copy or Cut by the menu or a key: the browser's own command, whose event
   * the table or the open cell fills with every flavour. Only when that is
   * refused does the host's clipboard take the text.
   */
  async copyFromMenu(range: CellRange, cut: boolean): Promise<void> {
    const inner = this.selection.range ? undefined : this.projection.inner;
    // A menu removes its focused DOM before the action runs: restore focus,
    // which also names the table or cell the event is for.
    (inner ?? this.grid.root).focus();
    if (this.environment.browserCopy(cut ? "cut" : "copy")) {
      return;
    }
    const selection = inner?.state.selection.main;
    if (!inner || !selection || selection.empty) {
      await this.copyCellsThroughHost(range, cut);
      return;
    }
    const text = inner.state.sliceDoc(selection.from, selection.to);
    if (!cut) {
      void this.environment.copy(shownCellText(text));
      return;
    }
    await this.cutCellText(inner, text);
  }

  private async copyCellsThroughHost(
    range: CellRange,
    cut: boolean,
  ): Promise<void> {
    const grid = this.selection.range;
    // A cell the menu was opened on copies as its text.
    const [, text] = this.flavours(range)[0]!;
    if (!cut) {
      void this.environment.copy(text);
      return;
    }
    // The Cut clears only after the clipboard has the text, and only if the
    // table still holds what was copied; a write that fails keeps the cells.
    const expected = this.grid.block.source;
    if (!(await this.environment.copy(text))) {
      return;
    }
    if (expected !== this.grid.block.source || grid !== this.selection.range) {
      throw new Error(
        t("The table or selection changed before Cut completed. Cut again."),
      );
    }
    // A cell the menu was opened on is emptied, never a whole row or column.
    if (grid) {
      this.remove(range, true);
    } else {
      this.clearCells(range);
    }
  }

  /** A copy, cut or paste while cells are selected and the table has the focus. */
  route(event: ClipboardEvent): void {
    const { root } = this.grid;
    if (
      !this.selection.range ||
      !root.contains(root.ownerDocument.activeElement)
    ) {
      return;
    }
    if (event.type !== "paste") {
      this.copy(event, event.type === "cut");
    } else if (this.pasting.paste(event)) {
      event.preventDefault();
    }
    // The note must not act on it too, wherever the browser sent it.
    event.stopPropagation();
  }

  /**
   * Cut of selected cell text: the cut is for the cell it was copied from,
   * and clears nothing when the clipboard write fails or the cell changes.
   */
  private async cutCellText(
    inner: NonNullable<CellProjection["inner"]>,
    text: string,
  ): Promise<void> {
    // Menus remove their focused DOM before the action runs: restore focus so
    // blur cleanup does not close the editor while the clipboard is written.
    inner.focus();
    // The cell editor is retained and reused, so the cut is for the cell it
    // copied from: the same checks as paste's re-check after its read.
    const session = {
      revision: this.projection.sessionRevision,
      active: { ...this.projection.active },
    };
    if (!(await this.environment.copy(shownCellText(text)))) {
      inner.focus();
      return;
    }
    const now = inner.state.selection.main;
    if (
      inner !== this.projection.inner ||
      !isCurrentCellSession(this.projection, session) ||
      inner.state.sliceDoc(now.from, now.to) !== text
    ) {
      throw new Error(
        t("The selection changed before Cut completed. Cut again."),
      );
    }
    if (!this.isReadOnly) {
      inner.dispatch(inner.state.replaceSelection(""));
    }
    inner.focus();
  }

  async pasteFromMenu(range: CellRange, plainText = false): Promise<void> {
    if (this.isReadOnly) {
      return;
    }
    const expected = this.grid.block.source;
    const editor = this.projection.inner;
    // Word navigation mutates the retained editor's position object in place.
    const session = {
      revision: this.projection.sessionRevision,
      active: { ...this.projection.active },
    };
    const selection = editor?.state.selection;
    const grid = this.selection.range;
    const context = this.environment;
    if (!context.paste) {
      throw new Error(t("Use the keyboard paste shortcut in this view."));
    }
    // Menus remove their focused DOM before awaiting clipboard RPC.
    // Restore focus now so blur cleanup does not close a still-valid editor.
    (editor ?? this.grid.root).focus();
    const text = await context.paste();
    if (!this.grid.root.isConnected) {
      return;
    }
    if (
      expected !== this.grid.block.source ||
      editor !== this.projection.inner ||
      !isCurrentCellSession(this.projection, session) ||
      grid !== this.selection.range ||
      (selection && !selection.eq(editor.state.selection))
    ) {
      throw new Error(
        t(
          "The table or selection changed before paste completed. Paste again.",
        ),
      );
    }
    // The note may have turned read-only while the clipboard was read.
    if (!this.isReadOnly) {
      this.pasting.pasteText(text, range, plainText);
    }
  }

  clearCells(range: CellRange): void {
    if (this.isReadOnly) {
      return;
    }
    this.selection.activate(range);
    this.grid.replace(writeCells(this.grid.model, range, [[""]]));
    this.selection.highlight();
    this.grid.root.focus();
  }

  formatCells(range: CellRange, marker: string | null): void {
    // Not even the select-all a cell's formatting starts with.
    if (this.isReadOnly) {
      return;
    }
    if (this.projection.inner && !this.selection.range) {
      const editor = this.projection.inner;
      if (editor.state.selection.main.empty) {
        editor.dispatch({
          selection: { anchor: 0, head: editor.state.doc.length },
        });
      }
      if (marker) {
        this.environment.wrap(marker, editor);
      } else {
        const selected = editor.state.selection.main;
        editor.dispatch(
          editor.state.replaceSelection(
            this.environment.clearFormatting(
              editor.state.sliceDoc(selected.from, selected.to),
            ),
          ),
        );
      }
      editor.focus();
      return;
    }
    const values = rangeTexts(this.grid.model, range).map((row) =>
      row.map((text) =>
        marker === null
          ? this.environment.clearFormatting(text)
          : this.environment.toggleFormatting(text, marker),
      ),
    );
    this.grid.replace(writeCells(this.grid.model, range, values));
    this.grid.root.focus();
  }
}
