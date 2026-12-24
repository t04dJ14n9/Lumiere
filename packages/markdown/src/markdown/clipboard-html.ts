/**
 * Copies of the editor's own: the mark their HTML carries, the type their
 * table cells travel in, and which clipboard HTML a paste converts.
 */

/** Starts the HTML of a table or cell copy made here. */
export const COPY_MARKER = "<!-- vscodian -->";

/** Marks a cell's line copied with only a caret, which pastes as a line. */
export const LINE_TYPE = "vscodian/line";

/** A copied block's cells as JSON. Obsidian's name, so cells go between the two. */
export const CELLS_TYPE = "obsidian/table";

/**
 * The clipboard's HTML to convert to Markdown. There is none to convert in a
 * VS Code or Cursor editor copy (its HTML is syntax highlighting), in a copy
 * made here, or beside table cells (Obsidian's copy too): each has the source
 * as its text.
 */
export function clipboardHtml(
  data: {
    readonly types: readonly string[];
    getData(type: string): string;
  } | null,
): string {
  if (
    !data ||
    data.types.includes("vscode-editor-data") ||
    data.types.includes(CELLS_TYPE)
  ) {
    return "";
  }
  const html = data.getData("text/html").trim();
  return html.includes(COPY_MARKER) ? "" : html;
}
