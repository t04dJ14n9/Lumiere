/** Markdown as the list of blocks the diffs align and render. */
import { splitLines } from "./lines";
import { closesFence } from "./fences";
import { isSeparator } from "./table-delimiter";
import { continuesTable } from "../../markdown/dialect/table-rows";
import { parseTable } from "../../markdown/tables/model";

export type BlockKind =
  "frontmatter" | "code" | "math" | "table" | "heading" | "text";

/** A Markdown block: the unit the rendered diff aligns and renders. */
export interface Block {
  readonly kind: BlockKind;
  readonly text: string;
  /** 0-based, half-open source line range. */
  readonly from: number;
  readonly to: number;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}#{1,6}(\s|$)/;
const isTable = (line: string) => line.trimStart().startsWith("|");
const isMath = (line: string) => line.trim().startsWith("$$");
const startsOtherBlock = (line: string) =>
  FENCE.test(line) ||
  HEADING.test(line) ||
  isMath(line) ||
  LIST_ITEM.test(line) ||
  /^ {0,3}>/.test(line);

/**
 * Whether a table without leading pipes starts at line `i`: a header over a
 * delimiter row of its width, as the editor's parser reads it.
 */
function startsBareTable(lines: readonly string[], i: number): boolean {
  const header = lines[i]!;
  const below = lines[i + 1] ?? "";
  // Without a pipe, "---" underlines a heading.
  return (
    below.includes("|") &&
    isSeparator(below) &&
    !isTable(header) &&
    !startsOtherBlock(header) &&
    parseTable(`${header}\n${below}`) !== undefined
  );
}

/** Where the block starting at line `i` ends (exclusive), and its kind. */
function blockAt(lines: readonly string[], i: number): [BlockKind, number] {
  const line = lines[i]!;
  const fence = FENCE.exec(line);
  if (fence) {
    const marker = fence[1]!;
    const close = (next: string) =>
      closesFence(next, marker[0]!, marker.length);
    return ["code", scan(lines, i + 1, (next) => !close(next)) + 1];
  }
  if (isMath(line)) {
    const oneLine = line.trim().length > 2 && line.trim().endsWith("$$");
    return [
      "math",
      oneLine
        ? i + 1
        : scan(lines, i + 1, (next) => !next.trim().endsWith("$$")) + 1,
    ];
  }
  if (HEADING.test(line)) {
    return ["heading", i + 1];
  }
  if (isTable(line)) {
    return ["table", scan(lines, i, isTable)];
  }
  if (startsBareTable(lines, i)) {
    const isRow = (next: string) =>
      continuesTable(line, next.trimStart()) && !startsOtherBlock(next);
    return ["table", scan(lines, i + 2, isRow)];
  }
  const prose = (next: string, at: number) =>
    next.trim() !== "" &&
    !FENCE.test(next) &&
    !HEADING.test(next) &&
    !isTable(next) &&
    !isMath(next) &&
    !startsBareTable(lines, at);
  return ["text", scan(lines, i + 1, prose)];
}

/** The first line at or after `from` that fails `keep`, or the line count. */
function scan(
  lines: readonly string[],
  from: number,
  keep: (line: string, at: number) => boolean,
): number {
  let j = from;
  while (j < lines.length && keep(lines[j]!, j)) {
    j++;
  }
  return j;
}

function frontmatterEnd(lines: readonly string[]): number {
  if (lines[0] !== "---") {
    return 0;
  }
  const close = lines.findIndex(
    (line, index) => index > 0 && (line === "---" || line === "..."),
  );
  return close > 0 ? close + 1 : 0;
}

const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;

export interface SplitOptions {
  /**
   * Split lists into items, as the rendered diff aligns them: each item is a
   * block, and an indented paragraph after a blank line joins its item's
   * block, so it renders inside it.
   */
  readonly containers?: boolean;
}

/** The indent of a list item's marker, or -1 for a line that is not one. */
function itemIndent(line: string): number {
  return LIST_ITEM.test(line) ? line.length - line.trimStart().length : -1;
}

/** Whether `line` is an item at or left of `indent` (a sibling, not nested). */
const startsSibling = (line: string, indent: number) =>
  itemIndent(line) >= 0 && itemIndent(line) <= indent;

/** A list item that may interrupt a paragraph (CommonMark): bullet or 1. */
const INTERRUPTS = /^ {0,3}(?:[-+*]|1[.)])[ \t]+\S/;

/** Whether an indented `line` continues the item that opens at `from`. */
function continuesItem(lines: readonly string[], from: number, line: string) {
  const indent = itemIndent(lines[from]!);
  return indent >= 0 && /^[ \t]+\S/.test(line) && !startsSibling(line, indent);
}

/**
 * Where a text block from `from` (scanned on from `at`) ends when lists split
 * into items: before the next sibling item, or before a list that
 * interrupts a paragraph.
 */
function itemEnd(
  lines: readonly string[],
  from: number,
  at: number,
  end: number,
) {
  const indent = itemIndent(lines[from]!);
  for (let j = at + 1; j < end; j++) {
    const line = lines[j]!;
    if (indent >= 0 ? startsSibling(line, indent) : INTERRUPTS.test(line)) {
      return j;
    }
  }
  return end;
}

/** Split Markdown into blocks; blank lines separate blocks and belong to none. */
export function splitBlocks(text: string, options: SplitOptions = {}): Block[] {
  const lines = splitLines(text);
  const blocks: Block[] = [];
  const add = (kind: BlockKind, from: number, to: number) =>
    blocks.push({ kind, from, to, text: lines.slice(from, to).join("\n") });
  let i = frontmatterEnd(lines);
  if (i > 0) {
    add("frontmatter", 0, i);
  }
  while (i < lines.length) {
    if (lines[i]!.trim() === "") {
      i++;
      continue;
    }
    const [kind, scanned] = blockAt(lines, i);
    const items = options.containers && kind === "text";
    const last = blocks[blocks.length - 1];
    const joins =
      items &&
      last?.kind === "text" &&
      continuesItem(lines, last.from, lines[i]!);
    const from = joins ? last.from : i;
    const end = items ? itemEnd(lines, from, i, scanned) : scanned;
    const to = Math.min(Math.max(end, i + 1), lines.length);
    if (joins) {
      blocks.pop();
    }
    add(kind, from, to);
    i = to;
  }
  return blocks;
}
