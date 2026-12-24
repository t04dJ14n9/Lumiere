import type { ChangeSpec, Text } from "@codemirror/state";
import { isThematicBreakLine } from "./list-markup";

/**
 * Numbering of ordered lists, for the editor's list keys. A run is the items
 * of one list level: ordered items with the same indentation and delimiter,
 * with only blank lines, deeper lines and text that continues an item between
 * them.
 */

const ORDERED = /^((?:[ \t]*>[ \t]?)*[ \t]*)(\d{1,9})([.)])(?=[ \t]|$)/u;

/** After its quotes and indentation: what text continuing an item is not. */
const STARTS_BLOCK =
  /^(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|#{1,6}(?:[ \t]|$)|```|~~~|\$\$)/u;
const QUOTES_AND_INDENT = /^(?:[ \t]*>[ \t]?)*[ \t]*/u;

/** Whether the number at `pos` is literal text, as in a code block. */
type Literal = (pos: number) => boolean;

export interface OrderedItem {
  line: number;
  /** Indentation in columns, quotes included. */
  depth: number;
  number: number;
  delimiter: string;
  /** Where the number starts and ends in the document. */
  from: number;
  to: number;
}

function columns(text: string, tabSize: number): number {
  let column = 0;
  for (const char of text) {
    column = char === "\t" ? column + tabSize - (column % tabSize) : column + 1;
  }
  return column;
}

function lineDepth(text: string, tabSize: number): number {
  return columns(QUOTES_AND_INDENT.exec(text)![0], tabSize);
}

/**
 * Whether line `n` is text that continues the item above it, as a line right
 * under other text does: after a blank line it would be a new paragraph.
 */
function continuesText(doc: Text, n: number): boolean {
  const { text } = doc.line(n);
  const rest = text.replace(QUOTES_AND_INDENT, "");
  return (
    !STARTS_BLOCK.test(rest) &&
    !isThematicBreakLine(text) &&
    (n === 1 || doc.line(n - 1).text.replace(QUOTES_AND_INDENT, "") !== "")
  );
}

export function orderedItem(
  doc: Text,
  line: number,
  tabSize: number,
  literal?: Literal,
): OrderedItem | undefined {
  const { text, from } = doc.line(line);
  const match = ORDERED.exec(text);
  if (!match) {
    return undefined;
  }
  const [, prefix = "", digits = "", delimiter = ""] = match;
  if (literal?.(from + prefix.length)) {
    return undefined;
  }
  return {
    line,
    depth: columns(prefix, tabSize),
    number: Number(digits),
    delimiter,
    from: from + prefix.length,
    to: from + prefix.length + digits.length,
  };
}

/**
 * The other items of `item`'s run above it (`step` -1) or below it (1), the
 * nearest first, so that a caller can stop as soon as it knows enough.
 */
export function* runSiblings(
  doc: Text,
  item: OrderedItem,
  step: -1 | 1,
  { tabSize, literal }: { tabSize: number; literal?: Literal | undefined },
): Generator<OrderedItem, void> {
  for (let n = item.line + step; n >= 1 && n <= doc.lines; n += step) {
    const other = orderedItem(doc, n, tabSize, literal);
    if (other?.depth === item.depth && other.delimiter === item.delimiter) {
      yield other;
      continue;
    }
    // Blank, deeper and continuation lines lie inside the run; else it ends.
    const { text } = doc.line(n);
    const isInside =
      text.trim() === "" ||
      lineDepth(text, tabSize) > item.depth ||
      continuesText(doc, n);
    if (!isInside) {
      return;
    }
  }
}

/** The items of the run the ordered item on `line` belongs to, in order. */
export function orderedRun(
  doc: Text,
  line: number,
  tabSize: number,
  literal?: Literal,
): OrderedItem[] {
  const item = orderedItem(doc, line, tabSize, literal);
  if (!item) {
    return [];
  }
  const reading = { tabSize, literal };
  const above = [...runSiblings(doc, item, -1, reading)];
  const below = runSiblings(doc, item, 1, reading);
  return [...above.reverse(), item, ...below];
}

/** Whether `run` (in line order) has an item on `line`. */
function hasItemOn(run: readonly OrderedItem[], line: number): boolean {
  let low = 0;
  let high = run.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const at = run[middle]!.line;
    if (at === line) {
      return true;
    }
    if (at < line) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return false;
}

/** Where runs start counting, other than at their first item's number. */
export interface RunStarts {
  /** Runs whose first item is on one of these lines count from 1. */
  restart?: ReadonlySet<number>;
  /** Runs whose first item is on one of these lines count from its number. */
  kept?: ReadonlyMap<number, number>;
  /** Lines that only look like items are left as they are. */
  literal?: Literal;
}

/**
 * Number the runs holding the `candidates` lines consecutively, each from
 * its first item, or from where `starts` says.
 */
export function renumberRuns(
  doc: Text,
  candidates: Iterable<number>,
  tabSize: number,
  { restart, kept, literal }: RunStarts = {},
): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  // Every item of a run has the same run, so a candidate inside one already
  // numbered needs no search: a paste of many lines in a long list reads it
  // once. The runs are kept as they were found, and a candidate is looked up in
  // them, so a long run costs no more to remember than to read.
  const numbered: OrderedItem[][] = [];
  for (const candidate of candidates) {
    if (
      candidate < 1 ||
      candidate > doc.lines ||
      numbered.some((run) => hasItemOn(run, candidate))
    ) {
      continue;
    }
    const run = orderedRun(doc, candidate, tabSize, literal);
    const head = run[0];
    if (!head) {
      continue;
    }
    numbered.push(run);
    let next = restart?.has(head.line)
      ? 1
      : (kept?.get(head.line) ?? head.number);
    for (const item of run) {
      if (item.number !== next) {
        changes.push({ from: item.from, to: item.to, insert: String(next) });
      }
      next++;
    }
  }
  return changes;
}

/**
 * Number the runs around the `moved` lines consecutively, as Obsidian does
 * after items move in or out a level: each run counts on from its first item,
 * or from 1 where its first item is one that moved.
 */
export function renumberAround(
  doc: Text,
  moved: ReadonlySet<number>,
  tabSize: number,
  literal?: Literal,
): ChangeSpec[] {
  // Each block of moved lines, with the line on either side of it.
  const around = [...moved].flatMap((line) => [
    ...(moved.has(line - 1) ? [] : [line - 1, line]),
    ...(moved.has(line + 1) ? [] : [line + 1]),
  ]);
  return renumberRuns(doc, around, tabSize, {
    restart: moved,
    ...(literal && { literal }),
  });
}
