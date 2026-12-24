import type { EditorView } from "@codemirror/view";
export interface Formatting {
  /** `fromKey`: run by a hotkey (see `wrapSelection`). */
  wrap(
    marker: string,
    view: EditorView,
    options?: { fromKey?: boolean },
  ): boolean;
  clear(source: string): string;
  /** `source` with the marker toggled over all of it. */
  toggle(source: string, marker: string): string;
}
/** Table cells selected as a grid, which the note's caret does not follow. */
export interface CellSelection {
  /** Toggle the marker over each cell; null clears its formatting. */
  format(marker: string | null): void;
}
declare module "@workshop/core" {
  interface Events {
    /** @mode bail */ "formatting/cellSelection": () =>
      CellSelection | undefined;
  }
  interface Services {
    formatting: Formatting;
  }
}
