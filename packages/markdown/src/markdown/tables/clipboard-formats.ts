import {
  lineCells,
  parseTable,
  rangeTexts,
  rectangle,
  serializeTable,
  type CellRange,
  type Table,
} from "./model";
import { splitTabSeparated } from "./tab-separated";

/** Tab-separated cells, as spreadsheets copy them. */
export function copyCells(table: Table, range: CellRange): string {
  return rangeTexts(table, range)
    .map((row) => row.map((text) => text.replace(/\\\|/g, "|")).join("\t"))
    .join("\n");
}

/** Plain cell texts for a range (pipes unescaped), as Obsidian `obsidian/table` rows. */
function copyCellsRows(table: Table, range: CellRange): string[][] {
  return rangeTexts(table, range).map((row) =>
    row.map((text) => text.replace(/\\\|/g, "|")),
  );
}

/**
 * Markdown table fragment for the selection (first row as header + alignment
 * line), matching Obsidian `getTableString` / `text/markdown` on copy.
 */
export function copyCellsMarkdown(table: Table, range: CellRange): string {
  const area = rectangle(range);
  const rows = copyCellsRows(table, range);
  const alignments = table.alignments.slice(area.left, area.right + 1);
  return serializeTable(rows, alignments);
}

/** Simple HTML table for `text/html` (Obsidian uses markdown→HTML; we emit a table). */
export function copyCellsHtml(table: Table, range: CellRange): string {
  const rows = copyCellsRows(table, range);
  const escape = (value: string): string =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const body = rows
    .map((row, index) => {
      const tag = index === 0 ? "th" : "td";
      return (
        "<tr>" +
        row.map((cell) => `<${tag}>${escape(cell)}</${tag}>`).join("") +
        "</tr>"
      );
    })
    .join("");
  return `<!-- vscodian-table -->\n<table>\n${body}\n</table>`;
}

/** Obsidian-compatible structured payload (`obsidian/table`). */
export function copyCellsObsidian(
  table: Table,
  range: CellRange,
): { rows: string[][]; alignment: string[] } {
  const area = rectangle(range);
  return {
    rows: copyCellsRows(table, range),
    alignment: table.alignments
      .slice(area.left, area.right + 1)
      .map((alignment) => alignment ?? ""),
  };
}

/**
 * The cell rows of an `obsidian/table` payload, or undefined unless it is a
 * non-empty list of non-empty rows of text. The clipboard is another
 * program's data: anything else falls back to the text flavors.
 */
export function pastedObsidianRows(payload: string): string[][] | undefined {
  let rows: unknown;
  try {
    rows = (JSON.parse(payload) as { rows?: unknown } | null)?.rows;
  } catch {
    return undefined;
  }
  const isTextRow = (row: unknown): row is string[] =>
    Array.isArray(row) &&
    row.length > 0 &&
    row.every((cell) => typeof cell === "string");
  return Array.isArray(rows) && rows.length > 0 && rows.every(isTextRow)
    ? rows
    : undefined;
}

/**
 * Parse a markdown table fragment into cell rows (skips the alignment line).
 * Rows are read as the editor reads them: escaped pipes stay in their cell,
 * short rows are padded, and only a blank line ends the table.
 */
export function pastedMarkdownCells(text: string): string[][] {
  const table = parseTable(text.replace(/\r\n?/g, "\n").trim());
  if (!table) {
    return [[text]];
  }
  return table.rows.map((row) =>
    row.map((cell) => cell.text.replace(/\\\|/g, "|")),
  );
}

/**
 * The grid of cells `text` stands for: a Markdown table, rows that each start
 * and end with a pipe, or tab-separated text. Undefined when it is none of
 * these. `fromHtml` marks text converted from HTML, where an empty header row
 * stands for a table that had none.
 */
export function tabularCells(
  text: string,
  fromHtml = false,
): string[][] | undefined {
  const lines = contentLines(text);
  const rows = pipeRows(lines);
  if (!rows) {
    const content = lines.join("\n");
    return content.includes("\t") ? pastedCells(content) : undefined;
  }
  const hasEmptyHeader = rows.length > 1 && !rows[0]!.some(Boolean);
  return fromHtml && hasEmptyHeader ? rows.slice(1) : rows;
}

/**
 * The lines of `text`, without the blank ones before and after the content. A
 * line of tabs is an empty row of a spreadsheet, not a blank line.
 */
function contentLines(text: string): string[] {
  const lines = text.split(/\r\n?|\n/);
  const hasText = (line: string) => !/^ *$/.test(line);
  const first = lines.findIndex(hasText);
  const end = lines.length - [...lines].reverse().findIndex(hasText);
  return first < 0 ? [] : lines.slice(first, end);
}

/**
 * The rows of a Markdown table, or of lines that each start and end with a
 * pipe, the first of which sets the number of columns. A blank line makes it
 * neither, so nothing after the gap is lost.
 */
function pipeRows(lines: string[]): string[][] | undefined {
  if (lines.some((line) => !line.trim())) {
    return undefined;
  }
  const unescaped = (cell = "") => cell.replace(/\\\|/g, "|");
  const table = parseTable(lines.join("\n"));
  if (table) {
    return table.rows.map((row) => row.map((cell) => unescaped(cell.text)));
  }
  const isFenced = (line: string) => /^\|.*\|$/.test(line.trim());
  if (lines.length === 0 || !lines.every(isFenced)) {
    return undefined;
  }
  const rows = lines.map(lineCells);
  return rows.map((row) => rows[0]!.map((_, column) => unescaped(row[column])));
}

/** Split tab-separated clipboard text into rows of cell values. */
export function pastedCells(text: string): string[][] {
  return splitTabSeparated(text);
}
