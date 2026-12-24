export interface Cell {
  text: string;
  from: number;
  to: number;
  rawFrom: number;
  rawTo: number;
  missing?: boolean;
}

export interface Table {
  rows: Cell[][];
  alignments: ("left" | "center" | "right" | null)[];
  source: string;
  /**
   * The texts of each row's cells past the header's width. GFM does not
   * render them, but they are the note's text: rewrites carry them along.
   */
  surplus: string[][];
}

export interface CellPosition {
  row: number;
  column: number;
}
export interface CellRange {
  anchor: CellPosition;
  head: CellPosition;
  /** The cell holding the caret, where Tab moves from: the anchor if unset. */
  caret?: CellPosition;
}

/** Pipes preceded by an odd number of backslashes belong to the cell. */
function boundaries(line: string): number[] {
  const result: number[] = [];
  let escapes = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (char === "|" && escapes % 2 === 0) {
      result.push(index);
    }
    escapes = char === "\\" ? escapes + 1 : 0;
  }
  return result;
}

function cells(line: string, offset: number): Cell[] {
  const pipes = boundaries(line);
  let start = 0;
  let end = line.length;
  if (pipes[0] !== undefined && !line.slice(0, pipes[0]).trim()) {
    start = pipes.shift()! + 1;
  }
  const last = pipes.at(-1);
  if (last !== undefined && !line.slice(last + 1).trim()) {
    end = last;
    pipes.pop();
  }
  const cuts = [start - 1, ...pipes, end];
  return cuts.slice(1).map((cut, index) => {
    const rawFrom = cuts[index]! + 1;
    const raw = line.slice(rawFrom, cut);
    const from = rawFrom + raw.length - raw.trimStart().length;
    const to = Math.max(from, cut - (raw.length - raw.trimEnd().length));
    return {
      text: line.slice(from, to),
      from: offset + from,
      to: offset + to,
      rawFrom: offset + rawFrom,
      rawTo: offset + cut,
    };
  });
}

/** The texts of one line's cells, as a table's row reads them. */
export function lineCells(line: string): string[] {
  return cells(line, 0).map((cell) => cell.text);
}

export function parseTable(source: string): Table | undefined {
  const lines = source.split("\n");
  if (lines.length < 2 || boundaries(lines[0]!).length === 0) {
    return undefined;
  }
  const header = cells(lines[0]!, 0);
  const divider = cells(lines[1]!, lines[0]!.length + 1);
  if (
    header.length < 1 ||
    divider.length !== header.length ||
    divider.some((cell) => !/^:?-+:?$/.test(cell.text))
  ) {
    return undefined;
  }
  const alignments = divider.map((cell) => {
    const left = cell.text.startsWith(":");
    const right = cell.text.endsWith(":");
    if (left && right) {
      return "center" as const;
    }
    if (left) {
      return "left" as const;
    }
    return right ? ("right" as const) : null;
  });
  const rows = [header];
  const surplus: string[][] = [[]];
  let offset = lines[0]!.length + lines[1]!.length + 2;
  for (const line of lines.slice(2)) {
    if (!line.trim()) {
      break;
    }
    const row = cells(line, offset);
    surplus.push(row.splice(header.length).map((cell) => cell.text));
    while (row.length < header.length) {
      row.push({
        text: "",
        from: offset + line.length,
        to: offset + line.length,
        rawFrom: offset + line.length,
        rawTo: offset + line.length,
        missing: true,
      });
    }
    rows.push(row);
    offset += line.length + 1;
  }
  return { source, rows, alignments, surplus };
}

/** Each row's cell texts followed by its surplus cells, for rewrites that move rows. */
export function rowTexts(table: Table): string[][] {
  return table.rows.map((row, index) => [
    ...row.map((cell) => cell.text),
    ...(table.surplus[index] ?? []),
  ]);
}

/** Rows of `width` cells, each followed by the surplus of the row it came from. */
function withSurplus(
  rows: readonly (readonly string[])[],
  surplus: readonly (readonly string[])[],
  width: number,
): string[][] {
  return rows.map((row, index) => [
    ...Array.from({ length: width }, (_, column) => row[column] ?? ""),
    ...(surplus[index] ?? []),
  ]);
}

export function rectangle(range: CellRange) {
  return {
    top: Math.min(range.anchor.row, range.head.row),
    bottom: Math.max(range.anchor.row, range.head.row),
    left: Math.min(range.anchor.column, range.head.column),
    right: Math.max(range.anchor.column, range.head.column),
  };
}

export function cellText(text: string): string {
  // Most cells need neither: serializing a large table writes every cell.
  if (!/[|\r\n]/.test(text)) {
    return text;
  }
  let result = "";
  let escapes = 0;
  for (const char of text.replace(/\r\n?|\n/g, "<br>")) {
    if (char === "|" && escapes % 2 === 0) {
      result += "\\";
    }
    result += char;
    escapes = char === "\\" ? escapes + 1 : 0;
  }
  return result;
}

/** Padding belongs to the column; whitespace typed in a cell belongs to its text. */
export function cellPadding(
  text: string,
  width: number,
  alignment: Table["alignments"][number],
): { before: number; after: number } {
  const extra = Math.max(0, width - text.length);
  let before = 0;
  if (alignment === "right") {
    before = extra;
  } else if (alignment === "center") {
    before = Math.floor(extra / 2);
  }
  return { before, after: extra - before };
}

/**
 * Structural edits normalize table layout in one outer-document transaction.
 * Cells past the alignments' width are surplus: written after the row, unpadded.
 * A header with surplus (a wider body row moved to the top) widens the table
 * instead: a header wider than its delimiter row is not a table.
 */
export function serializeTable(
  rows: readonly (readonly string[])[],
  tableAlignments: Table["alignments"],
): string {
  const headerWidth = rows[0]?.length ?? 0;
  const alignments = [
    ...tableAlignments,
    ...Array<null>(Math.max(0, headerWidth - tableAlignments.length)).fill(
      null,
    ),
  ];
  const width = alignments.length;
  const normalized = rows.map((row) =>
    Array.from({ length: width }, (_, column) => cellText(row[column] ?? "")),
  );
  const surplus = rows.map((row) =>
    row
      .slice(width)
      .map((text) => ` ${cellText(text)} |`)
      .join(""),
  );
  const lengths = Array.from({ length: width }, (_, column) =>
    Math.max(3, ...normalized.map((row) => row[column]!.length)),
  );
  const rowText = (row: readonly string[]) =>
    `| ${row
      .map((text, column) => {
        const padding = cellPadding(
          text,
          lengths[column]!,
          alignments[column]!,
        );
        return " ".repeat(padding.before) + text + " ".repeat(padding.after);
      })
      .join(" | ")} |`;
  const divider = alignments.map((alignment, column) => {
    const length = lengths[column]!;
    if (alignment === "center") {
      return ":" + "-".repeat(Math.max(1, length - 2)) + ":";
    }
    if (alignment === "left") {
      return ":" + "-".repeat(length - 1);
    }
    if (alignment === "right") {
      return "-".repeat(length - 1) + ":";
    }
    return "-".repeat(length);
  });
  return [
    rowText(normalized[0] ?? Array(width).fill("")) + (surplus[0] ?? ""),
    rowText(divider),
    ...normalized
      .slice(1)
      .map((row, index) => rowText(row) + surplus[index + 1]),
  ].join("\n");
}

/** The source text of each cell in a range, row by row. */
export function rangeTexts(table: Table, range: CellRange): string[][] {
  const area = rectangle(range);
  return table.rows
    .slice(area.top, area.bottom + 1)
    .map((row) =>
      row.slice(area.left, area.right + 1).map((cell) => cell.text),
    );
}

/** The cell whose raw source, including padding, contains an offset. */
export function cellAtOffset(
  table: Table,
  offset: number,
): CellPosition | undefined {
  for (let row = 0; row < table.rows.length; row++) {
    const column = table.rows[row]!.findIndex(
      (cell) => cell.rawFrom <= offset && offset <= cell.rawTo,
    );
    if (column >= 0) {
      return { row, column };
    }
  }
  return undefined;
}

/** Source entry follows the measured Vim pipe ownership, including its delimiter quirk. */
export function cellForSourceOffset(
  table: Table,
  offset: number,
): { position: CellPosition; offset: number } | undefined {
  if (offset < 0 || offset > table.source.length) {
    return undefined;
  }
  const line = table.source.slice(0, offset).split("\n").length - 1;
  // A delimiter-line landing opens the last row's first cell, regardless of column.
  if (line === 1) {
    return { position: { row: table.rows.length - 1, column: 0 }, offset: 0 };
  }
  const row = line === 0 ? 0 : line - 1;
  const cells = table.rows[row];
  const first = cells?.[0];
  const last = cells?.at(-1);
  if (!cells || !first || !last) {
    return undefined;
  }
  // The leading and final pipes belong to no cell; Obsidian falls back to column zero.
  if (offset < first.rawFrom || offset >= last.rawTo) {
    return { position: { row, column: 0 }, offset: 0 };
  }
  const column = cells.findIndex(
    (cell) => cell.rawFrom <= offset && offset <= cell.rawTo,
  );
  const cell = cells[column];
  if (!cell) {
    return { position: { row, column: 0 }, offset: 0 };
  }
  return {
    position: { row, column },
    offset: Math.max(0, Math.min(cell.text.length, offset - cell.from)),
  };
}

/** Values written from a range's first cell on. */
interface Fill {
  values: readonly (readonly string[])[];
  top: number;
  left: number;
  height: number;
  width: number;
  /** One column of values, taken by every column written. */
  isOneColumn: boolean;
}

/**
 * Write `values` from the range's first cell on, adding rows and columns as
 * needed. One row of values fills every row of the range, and one column every
 * column of it. `alignment`, one per column of `values`, is taken by new
 * columns, and by all of them when the write starts in the header.
 */
export function writeCells(
  table: Table,
  range: CellRange,
  values: readonly (readonly string[])[],
  alignment?: Table["alignments"],
): string {
  const rows = table.rows.map((row) => row.map((cell) => cell.text));
  const alignments = [...table.alignments];
  const area = rectangle(range);
  const columns = Math.max(0, ...values.map((row) => row.length));
  const fill: Fill = {
    values,
    top: area.top,
    left: area.left,
    height: values.length === 1 ? area.bottom - area.top + 1 : values.length,
    width: columns === 1 ? area.right - area.left + 1 : columns,
    isOneColumn: columns === 1,
  };
  while (alignments.length < fill.left + fill.width) {
    alignments.push(null);
  }
  if (alignment) {
    alignColumns(alignments, fill, {
      alignment,
      kept: fill.top === 0 ? 0 : table.alignments.length,
    });
  }
  fillCells(rows, fill);
  return serializeTable(
    withSurplus(rows, table.surplus, alignments.length),
    alignments,
  );
}

/** The columns written from `kept` on take the values' alignment. */
function alignColumns(
  alignments: Table["alignments"],
  { left, width, isOneColumn }: Fill,
  { alignment, kept }: { alignment: Table["alignments"]; kept: number },
): void {
  for (let column = Math.max(left, kept); column < left + width; column++) {
    const source = isOneColumn ? 0 : column - left;
    alignments[column] = alignment[source] ?? null;
  }
}

function fillCells(
  rows: string[][],
  { values, top, left, height, width, isOneColumn }: Fill,
): void {
  while (rows.length < top + height) {
    rows.push([]);
  }
  for (let row = 0; row < height; row++) {
    const source = values[values.length === 1 ? 0 : row];
    const target = rows[top + row]!;
    for (let column = 0; column < width; column++) {
      const value = source?.[isOneColumn ? 0 : column];
      // A short clipboard row leaves the cells it does not cover as they were;
      // only cells the table does not have yet start out empty.
      if (value !== undefined || target[left + column] === undefined) {
        target[left + column] = value ?? "";
      }
    }
  }
}

export function insertRow(table: Table, after: number): string {
  const rows = rowTexts(table);
  rows.splice(
    Math.max(1, after + 1),
    0,
    Array<string>(table.alignments.length).fill(""),
  );
  return serializeTable(rows, table.alignments);
}

export function insertColumn(table: Table, after: number): string {
  const rows = table.rows.map((row) => row.map((cell) => cell.text));
  const alignments = [...table.alignments];
  alignments.splice(after + 1, 0, null);
  for (const row of rows) {
    row.splice(after + 1, 0, "");
  }
  return serializeTable(
    withSurplus(rows, table.surplus, alignments.length),
    alignments,
  );
}
