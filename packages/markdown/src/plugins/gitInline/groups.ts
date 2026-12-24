/**
 * Which changes share a ghost. All changes inside one rendered block get one
 * "Before" above it, so a change is placed by the whole blocks it touches, in
 * the committed text and now, and changes whose blocks overlap are one group.
 */
import type { EditorState, Text } from "@codemirror/state";
import { splitBlocks } from "../../shared/diff";
import type { Block } from "../../shared/diff";
import type { DocHunk } from "../gitGutter/api";

export interface Change {
  readonly hunk: DocHunk;
  /** In a block Live Preview draws as one widget, where source marks are hidden. */
  readonly rendered: boolean;
  /** A rewritten passage too long to mark word by word. */
  readonly long: boolean;
  /** Lines added, with every committed block around them left in one piece. */
  readonly pureAddition: boolean;
}

export interface ChangeGroup {
  /** In document order. */
  readonly changes: readonly Change[];
  /** The offsets of the group's lines. */
  readonly range: { readonly from: number; readonly to: number };
}

export interface GroupingInput {
  readonly state: EditorState;
  readonly baseline: string;
  /** The top-level blocks a range of the note touches. */
  enclosing(from: number, to: number): { from: number; to: number };
  /** Whether a rewritten passage can still be marked word by word. */
  fits(hunk: DocHunk): boolean;
}

/** A half-open range of 0-based lines. */
interface Lines {
  readonly from: number;
  readonly to: number;
}

/** The lines a change replaced, and the lines that replaced them. */
interface LinePair {
  readonly then: Lines;
  readonly now: Lines;
}

interface Placed {
  readonly change: Change;
  readonly lines: Lines;
}

interface Blocks {
  readonly now: readonly Block[];
  readonly then: readonly Block[];
  readonly pairs: readonly LinePair[];
}

/** Blocks the live editor renders as one widget. */
const RENDERED: ReadonlySet<Block["kind"]> = new Set([
  "table",
  "code",
  "math",
  "frontmatter",
]);

export function groupByBlock(
  hunks: readonly DocHunk[],
  input: GroupingInput,
): ChangeGroup[] {
  const { doc } = input.state;
  const blocks: Blocks = {
    now: splitBlocks(doc.toString()),
    then: splitBlocks(input.baseline),
    pairs: hunks.map((hunk) => linePair(doc, hunk)),
  };
  const placed = hunks.map((hunk, index) =>
    place(hunk, blocks.pairs[index]!, { blocks, input }),
  );
  return merge(placed, input).map((group) => ({
    changes: group.changes.sort((a, b) => a.hunk.from - b.hunk.from),
    range: offsets(doc, group.lines),
  }));
}

function linePair(doc: Text, hunk: DocHunk): LinePair {
  const first = hunk.oldLine - 1;
  const count = hunk.kind === "added" ? 0 : hunk.old.split("\n").length;
  const then = { from: first, to: first + count };
  if (hunk.kind === "deleted") {
    const at = hunk.atEnd ? doc.lines : doc.lineAt(hunk.from).number - 1;
    return { then, now: { from: at, to: at } };
  }
  const now = {
    from: doc.lineAt(hunk.from).number - 1,
    to: doc.lineAt(hunk.to).number,
  };
  return { then, now };
}

/** The lines a change belongs to, and how it has to be shown. */
function place(
  hunk: DocHunk,
  pair: LinePair,
  { blocks, input }: { blocks: Blocks; input: GroupingInput },
): Placed {
  const current = touching(blocks.now, pair.now);
  // A block removed whole stays on its own; one that lost only some of its
  // lines (rows off the end of a table, say) is still the block they are in.
  const committed = touching(blocks.then, pair.then).filter(
    (block) =>
      hunk.kind !== "deleted" ||
      block.from < pair.then.from ||
      block.to > pair.then.to,
  );
  const rendered = [...current, ...committed].some((block) =>
    RENDERED.has(block.kind),
  );
  const long = !rendered && hunk.kind === "modified" && !input.fits(hunk);
  const images = committed.map((block) => ({
    block,
    lines: imageOf(blocks.pairs, block),
  }));
  let lines = union(pair.now, [...current, ...images.map((i) => i.lines)]);
  if (rendered || long) {
    lines = enclosingLines(input, lines);
  }
  const split = images.some(
    (image) =>
      RENDERED.has(image.block.kind) &&
      !blocks.now.some(
        (block) => block.from <= image.lines.from && block.to >= image.lines.to,
      ),
  );
  const pureAddition = hunk.kind === "added" && !split;
  return { change: { hunk, rendered, long, pureAddition }, lines };
}

/** The first index whose item is not `before`; the items are sorted by it. */
function firstNot<T>(
  items: readonly T[],
  before: (item: T) => boolean,
): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (before(items[middle]!)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The blocks sharing a line with the range, or holding an empty one inside. */
function touching(blocks: readonly Block[], lines: Lines): Block[] {
  const found: Block[] = [];
  let at = firstNot(blocks, (block) => block.to <= lines.from);
  while (at < blocks.length && blocks[at]!.from < lines.to) {
    found.push(blocks[at++]!);
  }
  return found;
}

/** Where a committed line is now; a changed one answers with its change's lines. */
function lineNow(pairs: readonly LinePair[], line: number): Lines {
  const pair = pairs[firstNot(pairs, (item) => item.then.from <= line) - 1];
  if (!pair) {
    return { from: line, to: line + 1 };
  }
  if (line < pair.then.to) {
    return pair.now;
  }
  const at = pair.now.to + line - pair.then.to;
  return { from: at, to: at + 1 };
}

/** The lines a committed block's text is on now. */
function imageOf(pairs: readonly LinePair[], block: Block): Lines {
  return {
    from: lineNow(pairs, block.from).from,
    to: lineNow(pairs, block.to - 1).to,
  };
}

function union(first: Lines, others: readonly Lines[]): Lines {
  let { from, to } = first;
  for (const lines of others) {
    from = Math.min(from, lines.from);
    to = Math.max(to, lines.to);
  }
  return { from, to };
}

function offsets(doc: Text, lines: Lines): { from: number; to: number } {
  const first = Math.min(lines.from + 1, doc.lines);
  const last = Math.max(first, Math.min(lines.to, doc.lines));
  return { from: doc.line(first).from, to: doc.line(last).to };
}

/** The lines of the top-level blocks these lines are in. */
function enclosingLines(input: GroupingInput, lines: Lines): Lines {
  const { doc } = input.state;
  const range = offsets(doc, lines);
  const block = input.enclosing(range.from, range.to);
  return union(lines, [
    {
      from: doc.lineAt(block.from).number - 1,
      to: doc.lineAt(block.to).number,
    },
  ]);
}

interface Group {
  readonly changes: Change[];
  readonly lines: Lines;
}

/** Whether a change is shown by a ghost of its block. */
export function needsGhost(change: Change): boolean {
  return change.rendered || change.long;
}

/** Two groups as one, over whole blocks again if it is shown by a ghost. */
function join(first: Group, second: Group, input: GroupingInput): Group {
  const changes = [...first.changes, ...second.changes];
  const lines = union(first.lines, [second.lines]);
  return {
    changes,
    lines: changes.some(needsGhost) ? enclosingLines(input, lines) : lines,
  };
}

/**
 * Changes whose lines overlap, as one group each; the groups are in document
 * order. An empty range (a block removed whole) joins only from strictly
 * inside another.
 */
function merge(placed: readonly Placed[], input: GroupingInput): Group[] {
  const sorted = [...placed].sort(
    (a, b) => a.lines.from - b.lines.from || a.lines.to - b.lines.to,
  );
  const groups: Group[] = [];
  for (const { change, lines } of sorted) {
    let group: Group = { changes: [change], lines };
    let last = groups.at(-1);
    // Widening to whole blocks can reach back over earlier groups.
    while (last && group.lines.from < last.lines.to) {
      groups.pop();
      group = join(last, group, input);
      last = groups.at(-1);
    }
    groups.push(group);
  }
  return groups;
}
