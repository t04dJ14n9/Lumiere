import { ChangeSet, Text } from "@codemirror/state";
export interface WireUpdate {
  clientID: string;
  changes: unknown[];
}
export function textDocument(text: string): Text {
  return Text.of(text.split(/\r\n?|\n/));
}

/**
 * The `Text` of what the host reports: `expected` itself when the host holds
 * exactly its text. Only for `\n` notes with no `\r`: otherwise the string
 * alone does not say how the host splits it into lines.
 */
export function hostTextDocument(
  hostText: string,
  eol: string,
  expected?: Text,
): Text {
  if (
    expected &&
    eol === "\n" &&
    expected.length === hostText.length &&
    !hostText.includes("\r") &&
    expected.sliceString(0, expected.length, eol) === hostText
  ) {
    return expected;
  }
  return textDocument(hostText);
}

/** One replacement of `from`–`to` (in the old text) by `insert`. */
export interface Hunk {
  from: number;
  to: number;
  insert: string;
}

/**
 * Turn a host/external rewrite into the smallest set of spans that explain it.
 *
 * A single prefix/suffix hunk will swallow unchanged text in the middle (a new
 * line above a table plus an edit in a later cell is the usual case). Carets
 * inside that swallowed span then map to one edge of the hunk, so typing after
 * an external edit can land in the wrong cell. Split on unique shared lines so
 * unchanged regions keep their positions.
 */
export function difference(before: string, after: string): ChangeSet {
  return ChangeSet.of(hunks(before, after), before.length);
}

/**
 * The replacements that turn `before` into `after`, in ascending order and
 * without overlap. Lines unique on both sides anchor the split (patience
 * diff): they are found once per level and only the longest run that keeps
 * their order is used, so a level costs one pass however the lines are ordered.
 * The text between anchors is diffed again, and the total work is capped:
 * past the cap a gap becomes one replacement, which is still correct.
 */
export function hunks(before: string, after: string): Hunk[] {
  const state = {
    out: [] as Hunk[],
    work: WORK_PER_CHAR * (before.length + after.length),
  };
  diffRange({ before, after, base: 0, depth: 0, cut: NO_CUT }, state);
  return state.out;
}

/** Work allowed per character of the two texts across every level of split. */
const WORK_PER_CHAR = 16;
/** Deeper splits than this are not worth their stack. */
const MAX_DEPTH = 64;

/**
 * Whether a span's first or last line continues outside it (the span was cut
 * inside a line). A cut line is not a whole line, so it cannot anchor a split.
 */
interface Cut {
  first: boolean;
  last: boolean;
}

const NO_CUT: Cut = { first: false, last: false };

/** One span to diff: `base` is where `before` starts in the whole old text. */
interface Span {
  before: string;
  after: string;
  base: number;
  depth: number;
  cut: Cut;
}

/** What a diff gathers as it goes: the hunks so far and the work left. */
interface DiffState {
  out: Hunk[];
  work: number;
}

function diffRange(span: Span, state: DiffState): void {
  const { before, after, base, depth, cut } = span;
  const { from, oldEnd, newEnd } = middle(before, after);
  if (from === oldEnd && from === newEnd) {
    return;
  }
  const oldMid = before.slice(from, oldEnd);
  const newMid = after.slice(from, newEnd);
  const at = base + from;
  state.work -= oldMid.length + newMid.length;
  const midCut: Cut = {
    first: from > 0 ? before[from - 1] !== "\n" : cut.first,
    last: oldEnd < before.length ? before[oldEnd] !== "\n" : cut.last,
  };
  const anchors =
    oldMid.length && newMid.length && depth < MAX_DEPTH && state.work >= 0
      ? lineAnchors(oldMid, newMid, midCut)
      : [];
  if (!anchors.length) {
    state.out.push({ from: at, to: at + oldMid.length, insert: newMid });
    return;
  }
  diffGaps({ at, depth, midCut, oldMid, newMid, anchors }, state);
}

/** The span between the common prefix and suffix: `from` to `oldEnd`/`newEnd`. */
function middle(
  before: string,
  after: string,
): { from: number; oldEnd: number; newEnd: number } {
  let from = 0;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (from < oldEnd && from < newEnd && before[from] === after[from]) {
    from++;
  }
  while (
    oldEnd > from &&
    newEnd > from &&
    before[oldEnd - 1] === after[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  return { from, oldEnd, newEnd };
}

/** Diff the gaps between the anchors, in order, so hunks come out ascending. */
function diffGaps(
  gaps: {
    at: number;
    depth: number;
    midCut: Cut;
    oldMid: string;
    newMid: string;
    anchors: LineAnchor[];
  },
  state: DiffState,
): void {
  const { at, depth, midCut, oldMid, newMid, anchors } = gaps;
  const ends = [
    ...anchors,
    { oldAt: oldMid.length, newAt: newMid.length, length: 0 },
  ];
  let oldAt = 0;
  let newAt = 0;
  for (let i = 0; i < ends.length; i++) {
    const anchor = ends[i]!;
    diffRange(
      {
        before: oldMid.slice(oldAt, anchor.oldAt),
        after: newMid.slice(newAt, anchor.newAt),
        base: at + oldAt,
        depth: depth + 1,
        cut: {
          first: oldAt === 0 && midCut.first,
          last: i === ends.length - 1 && midCut.last,
        },
      },
      state,
    );
    oldAt = anchor.oldAt + anchor.length;
    newAt = anchor.newAt + anchor.length;
  }
}

interface LineAnchor {
  oldAt: number;
  newAt: number;
  length: number;
}

/**
 * Lines (with their line break) that occur once on each side, in the order
 * they occur in the old text and the new text, as far as those orders agree.
 */
function lineAnchors(oldMid: string, newMid: string, cut: Cut): LineAnchor[] {
  const oldLines = linesOf(oldMid, cut);
  const seen = new Map<
    string,
    { oldCount: number; newCount: number; newAt: number }
  >();
  for (const line of oldLines) {
    const entry = seen.get(line.text);
    if (entry) {
      entry.oldCount++;
    } else {
      seen.set(line.text, { oldCount: 1, newCount: 0, newAt: -1 });
    }
  }
  for (const line of linesOf(newMid, cut)) {
    const entry = seen.get(line.text);
    if (entry) {
      entry.newCount++;
      entry.newAt = line.at;
    }
  }
  const pairs: LineAnchor[] = [];
  for (const line of oldLines) {
    const entry = seen.get(line.text)!;
    if (entry.oldCount === 1 && entry.newCount === 1) {
      pairs.push({
        oldAt: line.at,
        newAt: entry.newAt,
        length: line.text.length,
      });
    }
  }
  return increasingRun(pairs);
}

/** A span's whole lines, each with its line break and its offset in the span. */
function linesOf(text: string, cut: Cut): { text: string; at: number }[] {
  const lines: { text: string; at: number }[] = [];
  for (let at = 0; at < text.length;) {
    const end = text.indexOf("\n", at);
    const next = end < 0 ? text.length : end + 1;
    lines.push({ text: text.slice(at, next), at });
    at = next;
  }
  if (cut.first && lines.length) {
    lines.shift();
  }
  if (cut.last && lines.length && !lines.at(-1)!.text.endsWith("\n")) {
    lines.pop();
  }
  return lines;
}

/** The longest subsequence whose `newAt` rises (patience sorting, n log n). */
function increasingRun(pairs: LineAnchor[]): LineAnchor[] {
  const tails: number[] = [];
  const previous = new Array<number>(pairs.length);
  for (let i = 0; i < pairs.length; i++) {
    const value = pairs[i]!.newAt;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (pairs[tails[mid]!]!.newAt < value) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    previous[i] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = i;
  }
  const run: LineAnchor[] = [];
  for (let i = tails.length ? tails.at(-1)! : -1; i >= 0; i = previous[i]!) {
    run.push(pairs[i]!);
  }
  return run.reverse();
}
