import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { InputGrouping } from "../document/api";
import type { MenuItem } from "../editor/api";
import type { VimService } from "../vim/api";
import type { LinksService } from "../links/api";
import type { PasteData } from "../pasteHtml/api";
export type Action =
  | "save"
  | "undo"
  | "redo"
  | "close"
  | "saveClose"
  | "openAsText"
  | "toggleTextEditor";
/** Services captured by one table plugin instance, shared with its cell views. */
export interface TableEnvironment {
  language: Extension;
  /** The note's selection drawing, for a cell's editor (see EditorService). */
  selection: Extension;
  vim?: VimService;
  links?: LinksService;
  inputGroups(): InputGrouping;
  renderContent(element: HTMLElement, source: string, offset: number): void;
  disposeContent(element: HTMLElement): void;
  /** The cell text rendered into `element`, if it holds a rendering. */
  renderedSource(element: HTMLElement): string | undefined;
  /** The cell text `element` shows a finished rendering of, if any. */
  finishedSource(element: HTMLElement): string | undefined;
  /** The text `source` shows rendered as the cell at `offset` (see TableContent). */
  renderedText(
    source: string,
    offset: number,
    host: HTMLElement,
  ): Promise<string>;
  /** Keep `element`'s rendering for the same text, now at `offset`. */
  moveContent(element: HTMLElement, offset: number): void;
  position(
    source: string,
    element: HTMLElement,
    point: { clientX: number; clientY: number },
  ): number | undefined;
  wrap(
    marker: string,
    view: EditorView,
    options?: { fromKey?: boolean },
  ): boolean;
  canFormat: boolean;
  toggleFormatting(source: string, marker: string): string;
  clearFormatting(source: string): string;
  openMenu(
    owner: HTMLElement,
    items: readonly MenuItem[],
    point: { x: number; y: number },
    report: (message: string) => void,
  ): () => void;
  /**
   * The browser's own Copy or Cut, which fires the event the table or cell
   * fills; false when it is refused.
   */
  browserCopy(command: "copy" | "cut"): boolean;
  /** A cell's Markdown as HTML, for the clipboard. */
  cellHtml(source: string): string;
  /** Writes text to the clipboard. Resolves false when the write failed; it never rejects. */
  copy(text: string): Promise<boolean>;
  paste(): Promise<string>;
  /** Clipboard HTML as the note's paste converts it to Markdown. */
  convertPaste?(data: PasteData): Promise<PasteData>;
}
