import { CELLS_TYPE, COPY_MARKER } from "../clipboard-html";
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

/** What a copy puts on the clipboard, by type. */
export type Flavours = readonly (readonly [type: string, value: string])[];
/** A cell's Markdown as HTML. */
export type RenderCell = (markdown: string) => string;

/** Cells to write into a table, with their columns' alignments if known. */
export interface CellGrid {
  rows: string[][];
  alignment?: Table["alignments"];
}

/** A code span, or a line break as a cell writes one. */
const CODE_OR_BREAK = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|<br>/gi;

const unescapePipes = (text: string): string => text.replace(/\\\|/g, "|");

/**
 * A cell's text as it reads: `\|` is a pipe, and `<br>` outside a code span a
 * line break.
 */
export function shownCellText(source: string): string {
  return unescapePipes(
    source.replace(CODE_OR_BREAK, (found, code) => (code ? found : "\n")),
  );
}

/**
 * The line of a cell around `at`, lines ending at `<br>`; `end` is past that
 * break.
 */
export function cellLine(
  source: string,
  at: number,
): { from: number; to: number; end: number } {
  let from = 0;
  for (const found of source.matchAll(CODE_OR_BREAK)) {
    if (found[1]) {
      continue;
    }
    const end = found.index + found[0].length;
    if (at <= found.index) {
      return { from, to: found.index, end };
    }
    from = end;
  }
  return { from, to: source.length, end: source.length };
}

/** The flavours of text copied from one cell, `source` being its Markdown. */
export function cellFlavours(source: string, render: RenderCell): Flavours {
  const text = shownCellText(source);
  return [
    ["text/plain", text],
    ["text/markdown", text],
    ["text/html", COPY_MARKER + render(unescapePipes(source))],
  ];
}

/**
 * The flavours of a block of cells, as Obsidian offers them: a Markdown table
 * whose header is the block's first row, the same as HTML, and the cells.
 */
export function blockFlavours(
  table: Table,
  range: CellRange,
  render: RenderCell,
): Flavours {
  const area = rectangle(range);
  const rows = rangeTexts(table, range);
  const alignment = table.alignments.slice(area.left, area.right + 1);
  const markdown = serializeTable(rows, alignment);
  return [
    ["text/plain", markdown],
    ["text/markdown", markdown],
    ["text/html", COPY_MARKER + tableHtml(rows, alignment, render)],
    [CELLS_TYPE, JSON.stringify({ rows, alignment })],
  ];
}

function tableHtml(
  rows: readonly (readonly string[])[],
  alignment: Table["alignments"],
  render: RenderCell,
): string {
  const line = (tag: "th" | "td", cells: readonly string[]) =>
    `<tr>${cells
      .map((cell, column) => {
        const align = alignment[column];
        const attribute = align ? ` align="${align}"` : "";
        return `<${tag}${attribute}>${render(unescapePipes(cell))}</${tag}>`;
      })
      .join("")}</tr>`;
  const [header = [], ...rest] = rows;
  const body = rest.map((cells) => line("td", cells)).join("");
  return `<table><thead>${line("th", header)}</thead>${body && `<tbody>${body}</tbody>`}</table>`;
}

/**
 * The grid of a copied block's payload, or undefined unless its rows are a
 * non-empty list of non-empty rows of text. The clipboard is another
 * program's data: anything else falls back to the text flavors.
 */
export function pastedObsidianGrid(payload: string): CellGrid | undefined {
  let data: { rows?: unknown; alignment?: unknown } | null;
  try {
    data = JSON.parse(payload) as typeof data;
  } catch {
    return undefined;
  }
  const rows = data?.rows;
  const isCell = (cell: unknown) => cell === null || typeof cell === "string";
  const isRow = (row: unknown): row is (string | null)[] =>
    Array.isArray(row) && row.length > 0 && row.every(isCell);
  if (!Array.isArray(rows) || !rows.length || !rows.every(isRow)) {
    return undefined;
  }
  const width = Math.max(...rows.map((row) => row.length));
  const columns = Array.from({ length: width }, (_, column) => column);
  const alignment = data?.alignment;
  return {
    rows: rows.map((row) => columns.map((column) => row[column] ?? "")),
    ...(Array.isArray(alignment) && {
      alignment: columns.map((column) => knownAlignment(alignment[column])),
    }),
  };
}

function knownAlignment(value: unknown): Table["alignments"][number] {
  return value === "left" || value === "center" || value === "right"
    ? value
    : null;
}

/**
 * The grid of cells `text` stands for: a Markdown table, rows that each start
 * and end with a pipe, or tab-separated text. Undefined when it is none of
 * these. `fromHtml` marks text converted from HTML, where an empty header row
 * stands for a table that had none.
 */
export function tabularGrid(
  text: string,
  fromHtml = false,
): CellGrid | undefined {
  const lines = contentLines(text);
  const grid = pipeGrid(lines);
  if (!grid) {
    const content = lines.join("\n");
    return content.includes("\t")
      ? { rows: splitTabSeparated(content) }
      : undefined;
  }
  const { rows } = grid;
  const hasEmptyHeader = rows.length > 1 && !rows[0]!.some(Boolean);
  return fromHtml && hasEmptyHeader ? { ...grid, rows: rows.slice(1) } : grid;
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
 * The cells of a Markdown table, or of lines that each start and end with a
 * pipe, the first of which sets the number of columns. A blank line makes it
 * neither, so nothing after the gap is lost.
 */
function pipeGrid(lines: string[]): CellGrid | undefined {
  if (lines.some((line) => !line.trim())) {
    return undefined;
  }
  const table = parseTable(lines.join("\n"));
  if (table) {
    return {
      rows: table.rows.map((row) =>
        row.map((cell) => unescapePipes(cell.text)),
      ),
      alignment: table.alignments,
    };
  }
  const isFenced = (line: string) => /^\|.*\|$/.test(line.trim());
  if (lines.length === 0 || !lines.every(isFenced)) {
    return undefined;
  }
  const rows = lines.map(lineCells);
  return {
    rows: rows.map((row) =>
      rows[0]!.map((_, column) => unescapePipes(row[column] ?? "")),
    ),
  };
}

/**
 * What pasted text that is no table writes into cells, as in Obsidian;
 * `blockRows` is the height of the selected block, if one is. Tabbed text,
 * and lines over a block of rows, split into cells; other text fills every
 * cell of a block. Undefined leaves it to the open cell.
 */
export function plainCells(
  text: string,
  blockRows?: number,
): string[][] | undefined {
  const body = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  const isMultiLine = body.includes("\n");
  if (body.includes("\t") || (isMultiLine && (blockRows ?? 0) > 1)) {
    return splitTabSeparated(body);
  }
  if (blockRows === undefined) {
    return undefined;
  }
  // Lines that are one quoted spreadsheet field lose their quotes.
  const fields = splitTabSeparated(body);
  return isMultiLine && fields.length === 1 ? fields : [[body]];
}
