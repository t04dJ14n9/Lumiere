import type { ChangeSpec, EditorState } from "@codemirror/state";
import { dropLines } from "../../markdown/drop-lines";
import { inLiteralBlock } from "../../markdown/literal-blocks";
import { selectedLines } from "../../markdown/selected-lines";

const QUOTE = /^[ \t]{0,3}>[ \t]?/u;
/** A callout's `[!type]`, fold sign and the blanks after them. */
const HEADER = /^\[![^\]]+\][+-]?(?:[ \t]+|$)/u;
/** A line that would make a heading of the text above it. */
const UNDERLINE = /^\s*(?:=+|-+)\s*$/u;

/** A callout's first and last line numbers. */
interface Callout {
  first: number;
  last: number;
}

/** What happens to one line of a callout. */
interface LineRewrite {
  /** How many characters come off its start. */
  cut: number;
  isDropped: boolean;
  hasBlankBefore: boolean;
  hasBlankAfter: boolean;
}

function isHeader(state: EditorState, number: number): boolean {
  const { from, text } = state.doc.line(number);
  const quote = QUOTE.exec(text)![0].length;
  return HEADER.test(text.slice(quote)) && !inLiteralBlock(state, from + quote);
}

function findCallouts(state: EditorState): Callout[] {
  const callouts: Callout[] = [];
  let current: Callout | undefined;
  let isInQuote = false;
  for (let number = 1; number <= state.doc.lines; number++) {
    const isQuoted = QUOTE.test(state.doc.line(number).text);
    if (!isQuoted) {
      current = undefined;
    } else if (current) {
      current.last = number;
    } else if (!isInQuote && isHeader(state, number)) {
      current = { first: number, last: number };
      callouts.push(current);
    }
    isInQuote = isQuoted;
  }
  return callouts;
}

/** Whether an empty line belongs between two lines that become neighbours. */
function needsBlank(upper = "", lower = ""): boolean {
  const hasText = /[^>\s]/u;
  return hasText.test(upper) && hasText.test(lower);
}

/** The callout's `lines` as plain text between the lines `above` and `below`. */
function unquote(
  above: string | undefined,
  lines: readonly string[],
  below: string | undefined,
): LineRewrite[] {
  const rewrites = lines.map((line) => ({
    cut: QUOTE.exec(line)![0].length,
    isDropped: false,
    hasBlankBefore: false,
    hasBlankAfter: false,
  }));
  const header = rewrites[0]!;
  header.cut += HEADER.exec(lines[0]!.slice(header.cut))![0].length;
  const texts = lines.map((line, index) => line.slice(rewrites[index]!.cut));
  const title = texts[0]!;
  const next = texts[1] ?? below;
  if (title.trim()) {
    header.hasBlankBefore = needsBlank(above, title);
    header.hasBlankAfter = needsBlank(title, next);
  } else {
    // Kept as the empty line when the text around it would otherwise merge.
    header.isDropped = !needsBlank(above, next);
  }
  if (lines.length > 1 && UNDERLINE.test(below ?? "")) {
    rewrites.at(-1)!.hasBlankAfter = needsBlank(texts.at(-1), below);
  }
  return rewrites;
}

function calloutChanges(
  { doc }: EditorState,
  { first, last }: Callout,
): ChangeSpec[] {
  const text = (number: number) =>
    number >= 1 && number <= doc.lines ? doc.line(number).text : undefined;
  const lines = Array.from({ length: last - first + 1 }, (_, index) =>
    doc.line(first + index),
  );
  const rewrites = unquote(
    text(first - 1),
    lines.map((line) => line.text),
    text(last + 1),
  );
  return rewrites.flatMap<ChangeSpec>((rewrite, index) => {
    const { number, from, to } = lines[index]!;
    if (rewrite.isDropped) {
      return dropLines(doc, [number]);
    }
    const changes: ChangeSpec[] = [{ from, to: from + rewrite.cut }];
    // Before the break above, so a caret at the line's start stays with it.
    if (rewrite.hasBlankBefore) {
      changes.push({ from: from - 1, insert: "\n" });
    }
    if (rewrite.hasBlankAfter) {
      changes.push({ from: to, insert: "\n" });
    }
    return changes;
  });
}

/**
 * The edit that turns callouts back into plain text, for Insert Callout with
 * every selected line in one. Undefined, so that the command inserts, when a
 * line is outside them or the main selection is exactly one whole callout.
 */
export function calloutRemoval(state: EditorState): ChangeSpec[] | undefined {
  const callouts = findCallouts(state);
  const calloutAt = (number: number) =>
    callouts.find(({ first, last }) => first <= number && number <= last);
  const touched = selectedLines(state, { keepBlank: true });
  if (!touched.every((line) => calloutAt(line.number))) {
    return undefined;
  }
  const { from, to, empty, head } = state.selection.main;
  const { first, last } = calloutAt(state.doc.lineAt(head).number)!;
  const start = state.doc.line(first);
  const end = state.doc.line(last);
  const isWholeCallout =
    !empty &&
    from >= start.from &&
    from <= start.from + QUOTE.exec(start.text)![0].length &&
    to >= end.from + end.text.trimEnd().length &&
    to <= end.to;
  if (isWholeCallout) {
    return undefined;
  }
  const held = new Set(
    state.selection.ranges.map((range) =>
      calloutAt(state.doc.lineAt(range.head).number)!,
    ),
  );
  return [...held].flatMap((callout) => calloutChanges(state, callout));
}
