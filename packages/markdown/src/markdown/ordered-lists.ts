import type { ChangeSpec, Text } from "@codemirror/state";

/**
 * Numbering of ordered lists, for the editor's list keys. A run is the items
 * of one list level: ordered items with the same indentation and delimiter,
 * with only blank lines and deeper lines between them.
 */

const ORDERED = /^((?:[ \t]*>[ \t]?)*[ \t]*)(\d{1,9})([.)])(?=[ \t]|$)/u;

/** Whether the number at `pos` is literal text, as in a code block. */
type Literal = (pos: number) => boolean;

interface OrderedItem {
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
  return columns(/^(?:[ \t]*>[ \t]?)*[ \t]*/u.exec(text)![0], tabSize);
}

function orderedItem(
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
  const sameRun = (other: OrderedItem | undefined): boolean =>
    other !== undefined &&
    other.depth === item.depth &&
    other.delimiter === item.delimiter;
  // Blank and deeper lines lie inside the run; anything else ends it.
  const inside = (n: number): boolean => {
    const text = doc.line(n).text;
    return text.trim() === "" || lineDepth(text, tabSize) > item.depth;
  };
  const items = [item];
  for (let n = line - 1; n >= 1; n--) {
    const other = orderedItem(doc, n, tabSize, literal);
    if (sameRun(other)) {
      items.unshift(other!);
    } else if (!inside(n)) {
      break;
    }
  }
  for (let n = line + 1; n <= doc.lines; n++) {
    const other = orderedItem(doc, n, tabSize, literal);
    if (sameRun(other)) {
      items.push(other!);
    } else if (!inside(n)) {
      break;
    }
  }
  return items;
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
  /** Runs whose first item lies in these lines count from 1. */
  restart?: { first: number; last: number };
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
    const restarts =
      restart !== undefined &&
      head.line >= restart.first &&
      head.line <= restart.last;
    let next = restarts ? 1 : (kept?.get(head.line) ?? head.number);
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
 * Number the runs around `lines` consecutively, as Obsidian does after an
 * item moves in or out a level: each run counts on from its first item, or
 * from 1 where its first item is one that moved.
 */
export function renumberAround(
  doc: Text,
  lines: { first: number; last: number },
  tabSize: number,
  literal?: Literal,
): ChangeSpec[] {
  return renumberRuns(
    doc,
    [lines.first - 1, lines.first, lines.last + 1],
    tabSize,
    { restart: lines, ...(literal && { literal }) },
  );
}
