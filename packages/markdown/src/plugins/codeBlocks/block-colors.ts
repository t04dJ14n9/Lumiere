import type { ChangeDesc, EditorState, Range, Text } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import type { CodeTokenRange, HighlightedCode } from "./code-highlight";
import type * as CodeHighlighter from "./code-highlight";

/**
 * Up to this many characters of code, every edit colours the block from
 * scratch, which costs a key press a few milliseconds at most.
 */
const LONG_CODE = 5_000;
/** An edit that changes more than this many characters is not typing. */
const TYPED = 100;

interface Span {
  from: number;
  to: number;
}

/** A code block on screen: where its code is and what it is written in. */
export interface CodeBlockSource extends Span {
  language: string;
  segments: readonly Span[];
}

/** What a block was last coloured from. */
export interface ColoredBlock {
  language: string;
  length: number;
  /** Relative to the block, to tell that its code is where it was. */
  segments: readonly Span[];
  code: string;
  highlight: HighlightedCode;
  /** An edit reached the block since its code was last read. */
  touched: boolean;
  /**
   * Typed in and coloured the quick way: an incremental parse can differ from
   * a fresh one, and Prism has read only the changed lines. Coloured from
   * scratch once typing pauses.
   */
  provisional: boolean;
  /**
   * The marks of a long block of a language without a parser, made when it is
   * first typed in: they follow the text until it is read again.
   */
  kept?: DecorationSet | undefined;
  /** The edits whose lines `kept` has not been brought up to date with. */
  unmarked?: ChangeDesc | undefined;
}

/**
 * The blocks after an edit, keyed by where each one now starts. One of which
 * much was replaced is dropped, to be coloured at once.
 */
export function movedBlocks(
  blocks: ReadonlyMap<number, ColoredBlock>,
  changes: ChangeDesc,
): Map<number, ColoredBlock> {
  const moved = new Map<number, ColoredBlock>();
  for (const [from, block] of blocks) {
    let changed = 0;
    changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      if (fromA <= from + block.length && toA >= from) {
        changed += Math.max(toA - fromA, toB - fromB);
      }
    });
    if (changed <= TYPED) {
      const kept =
        block.kept ?? (changed > 0 ? marksToFollow(block, from) : undefined);
      moved.set(changes.mapPos(from, 1), {
        ...block,
        touched: block.touched || changed > 0,
        kept: kept?.map(changes),
        unmarked: kept && (block.unmarked?.composeDesc(changes) ?? changes),
      });
    }
  }
  return moved;
}

/** For a block that is too long to be read again on every key press. */
function marksToFollow(
  { highlight, code, segments }: ColoredBlock,
  blockFrom: number,
): DecorationSet | undefined {
  if (highlight.incremental || code.length <= LONG_CODE) {
    return undefined;
  }
  const inDocument = segments.map(({ from, to }) => ({
    from: blockFrom + from,
    to: blockFrom + to,
  }));
  return Decoration.set(
    tokenMarks(inDocument, highlight.tokens(0, code.length)),
    true,
  );
}

/**
 * The block's colours, reusing what `previous` holds: the code of an
 * untouched block is not even read again.
 */
export function colorBlock(
  state: EditorState,
  source: CodeBlockSource,
  previous: ColoredBlock | undefined,
  highlightSource: typeof CodeHighlighter.highlightSource,
): ColoredBlock {
  const { from, to, language } = source;
  const segments = source.segments.map((segment) => ({
    from: segment.from - from,
    to: segment.to - from,
  }));
  const same = previous?.language === language ? previous : undefined;
  if (same && !same.touched && isSameShape(same, to - from, segments)) {
    return same;
  }
  const code = source.segments
    .map((segment) => state.sliceDoc(segment.from, segment.to))
    .join("");
  const shape = {
    language,
    length: to - from,
    segments,
    touched: false,
    unmarked: undefined,
  };
  if (same?.code === code) {
    // Typed and taken back: what was read is exact again, and the marks that
    // followed the text have lost what was deleted and put back.
    const provisional = same.kept ? false : same.provisional;
    return { ...same, ...shape, provisional, kept: undefined };
  }
  const typed = typedIn(same, code, shape.length);
  if (typed?.kept) {
    const kept = markChangedLines(state, source, typed, highlightSource);
    return { ...typed, ...shape, kept, provisional: true };
  }
  const highlight = highlightSource(code, language, typed?.highlight);
  const provisional = !!typed && highlight.incremental;
  return { ...shape, code, highlight, provisional };
}

/**
 * The last reading of a long block that was typed in since. A short block,
 * and one that grew or shrank by more than typing does (its fence was opened
 * or closed), is coloured from scratch.
 */
function typedIn(
  previous: ColoredBlock | undefined,
  code: string,
  length: number,
): ColoredBlock | undefined {
  if (!previous || code.length <= LONG_CODE) {
    return undefined;
  }
  return Math.abs(length - previous.length) <= TYPED ? previous : undefined;
}

/**
 * The kept marks, with each changed line read on its own, so that a line
 * typed, moved, copied or put back by undo has its colours at once. The pause
 * reads it among the others.
 */
function markChangedLines(
  state: EditorState,
  { language, segments }: CodeBlockSource,
  { kept, unmarked }: ColoredBlock,
  highlightSource: typeof CodeHighlighter.highlightSource,
): DecorationSet {
  let marks = kept!;
  unmarked?.iterChangedRanges((_fromA, _toA, from, to) => {
    for (const line of codeLines(state.doc, segments, { from, to })) {
      const length = line.to - line.from;
      // A longer line would cost every key press what the block would, and a
      // line alone cannot tell that it is inside a string or a heredoc.
      if (length > LONG_CODE || isCrossedByToken(state.doc, marks, line)) {
        continue;
      }
      const text = state.sliceDoc(line.from, line.to);
      const tokens = highlightSource(text, language).tokens(0, length);
      marks = marks.update({
        filterFrom: line.from,
        filterTo: line.to,
        filter: (start, end) => end <= line.from || start >= line.to,
        add: tokenMarks([line], tokens),
        sort: true,
      });
    }
  });
  return marks;
}

/** The code on each line of `changed`, without list or quote markup. */
function codeLines(
  doc: Text,
  segments: readonly Span[],
  changed: Span,
): Span[] {
  const lines: Span[] = [];
  // After whole lines were put in, the line that follows them is as it was.
  const putWholeLines =
    changed.to > changed.from &&
    [changed.from, changed.to].every((at) => doc.lineAt(at).from === at);
  const end = Math.min(
    putWholeLines ? changed.to - 1 : changed.to,
    segments.at(-1)!.to,
  );
  let at = Math.max(changed.from, segments[0]!.from);
  while (at <= end) {
    const line = doc.lineAt(at);
    const code = segments.find(
      (segment) => segment.from < line.to && segment.to > line.from,
    );
    if (code) {
      lines.push({
        from: Math.max(line.from, code.from),
        to: Math.min(line.to, code.to),
      });
    }
    at = line.to + 1;
  }
  return lines;
}

/**
 * Whether a token runs into the line or out of it: a mark is on the line break
 * before or after. In a quote such a token has one mark on each line.
 */
function isCrossedByToken(
  doc: Text,
  marks: DecorationSet,
  { from, to }: Span,
): boolean {
  return [doc.lineAt(from).from - 1, to].some((lineBreak) => {
    let covered = false;
    marks.between(lineBreak, lineBreak + 1, (start, end) => {
      covered ||= start <= lineBreak && end > lineBreak;
    });
    return covered;
  });
}

function isSameShape(
  block: ColoredBlock,
  length: number,
  segments: readonly Span[],
): boolean {
  return (
    block.length === length &&
    block.segments.length === segments.length &&
    segments.every(
      (segment, index) =>
        segment.from === block.segments[index]!.from &&
        segment.to === block.segments[index]!.to,
    )
  );
}

function tokenMarks(
  segments: readonly Span[],
  tokens: readonly CodeTokenRange[],
): Range<Decoration>[] {
  return documentRanges(segments, tokens).map(({ from, to, classes }) =>
    Decoration.mark({ class: classes }).range(from, to),
  );
}

/** Add the block's marks for the part of the document that is `shown`. */
export function addBlockMarks(
  marks: Range<Decoration>[],
  block: ColoredBlock,
  { segments }: CodeBlockSource,
  shown: Span,
): void {
  if (block.kept) {
    // A mark that followed the text may now lie after the end of the code: the
    // fence was closed above it.
    const from = Math.max(shown.from, segments[0]!.from);
    const to = Math.min(shown.to, segments.at(-1)!.to);
    for (
      const cursor = block.kept.iter(from);
      cursor.value && cursor.from < to;
      cursor.next()
    ) {
      const start = Math.max(cursor.from, from);
      const end = Math.min(cursor.to, to);
      if (start < end) {
        marks.push(cursor.value.range(start, end));
      }
    }
    return;
  }
  const tokens = block.highlight.tokens(
    codeOffset(segments, shown.from),
    codeOffset(segments, shown.to),
  );
  for (const mark of tokenMarks(segments, tokens)) {
    marks.push(mark);
  }
}

/** How much of the code comes before the document position. */
function codeOffset(segments: readonly Span[], position: number): number {
  let offset = 0;
  for (const { from, to } of segments) {
    offset += Math.max(0, Math.min(to, position) - from);
  }
  return offset;
}

/**
 * Token offsets within the joined code, as document ranges. A token that
 * runs over a line end is split around the next line's list or quote markup.
 */
export function documentRanges(
  segments: readonly Span[],
  tokens: readonly CodeTokenRange[],
): CodeTokenRange[] {
  const starts: number[] = [];
  let length = 0;
  for (const segment of segments) {
    starts.push(length);
    length += segment.to - segment.from;
  }
  const ranges: CodeTokenRange[] = [];
  for (const token of tokens) {
    for (
      let index = segmentAt(starts, token.from);
      index < segments.length && starts[index]! < token.to;
      index++
    ) {
      const { from, to } = segments[index]!;
      const offset = from - starts[index]!;
      const range = {
        from: Math.max(from, offset + token.from),
        to: Math.min(to, offset + token.to),
        classes: token.classes,
      };
      if (range.from < range.to) {
        ranges.push(range);
      }
    }
  }
  return ranges;
}

/** The last segment starting at or before `offset`. */
function segmentAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}
