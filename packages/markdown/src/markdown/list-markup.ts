/**
 * The markup at the start of a Markdown line, for the editor's list keys:
 * indentation and blockquote markers, a list marker, a task box.
 */
export interface LineMarkup {
  /** Leading whitespace and blockquote markers, as in `"\t"` or `"> > "`. */
  quotes: string;
  /** The list marker and the space after it (`"- "`, `"1. "`), or `""`. */
  marker: string;
  /** The task box and the space after it (`"[ ] "`), or `""`. */
  task: string;
}

const MARKUP =
  /^((?:[ \t]*>[ \t]?)*[ \t]*)((?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)((?:\[[^\]\n]\])(?:[ \t]+|$))?)?/u;

export function lineMarkup(text: string): LineMarkup {
  const [, quotes = "", list = "", task = ""] = MARKUP.exec(text) ?? [];
  return { quotes, marker: list.slice(0, list.length - task.length), task };
}

/**
 * How many quotes the line is in, and where its last `>` ends. A marker comes
 * after at most three spaces or tabs.
 */
export function quoteMarks(text: string): { depth: number; end: number } {
  let depth = 0;
  let end = 0;
  for (let at = 0; at < text.length && at - end <= 3; at++) {
    if (text[at] === ">") {
      depth++;
      end = at + 1;
    } else if (text[at] !== " " && text[at] !== "\t") {
      break;
    }
  }
  return { depth, end };
}

/**
 * A line's quote markers, with the space after the last one, and the white
 * space that indents what follows them.
 */
export function splitIndent(text: string): { quote: string; indent: string } {
  let { end } = quoteMarks(text);
  if (end > 0 && text[end] === " ") {
    end++;
  }
  const rest = text.slice(end);
  return {
    quote: text.slice(0, end),
    indent: rest.slice(0, rest.length - rest.replace(/^[ \t]+/u, "").length),
  };
}

/**
 * A list line's nesting level as Obsidian reads it: one per tab or `spaces`
 * spaces of its indentation, so an item indented by less is beside the one
 * above, not in it.
 */
export function listLevel(indent: string, spaces = 4): number {
  return indent.match(new RegExp(`\\t| {${spaces}}`, "gu"))?.length ?? 0;
}

/** Where the line's own text starts, after its markup. */
export function textStart(text: string): number {
  const { quotes, marker, task } = lineMarkup(text);
  return quotes.length + marker.length + task.length;
}

/**
 * What a line continuing this one's block starts with, as Obsidian writes
 * it: the same indentation and quotes, with list markup turned into spaces
 * so the text lines up.
 */
export function continuationPrefix(text: string): string {
  const { quotes, marker, task } = lineMarkup(text);
  return quotes + " ".repeat(marker.length + task.length);
}

/**
 * Optional quotes, then a CommonMark thematic break (≤3 spaces, 3+ of the
 * same `*`/`-`/`_` with optional spaces). Used so Shift+Enter does not treat
 * `- - -` / `* * *` as list items (BH-093).
 */
const thematicBreakLine =
  /^((?:[ \t]*>[ \t]?)*)( {0,3}([-*_])(?:[ \t]*\3){2,}[ \t]*)$/u;

/**
 * Soft-break prefix for Shift+Enter: same as `continuationPrefix`, except a
 * thematic-break line keeps only its quote markers (BH-093). Spaced HRs like
 * `- - -` otherwise look like a list marker and pick up a 2-space indent.
 */
export function isThematicBreakLine(text: string): boolean {
  return thematicBreakLine.test(text);
}

export function softBreakPrefix(text: string): string {
  const match = thematicBreakLine.exec(text);
  if (match) {
    return match[1] ?? "";
  }
  return continuationPrefix(text);
}

/** Whether the line is only blockquote markers, as an empty quoted line is. */
export function isEmptyQuote(text: string): boolean {
  const { quotes, marker } = lineMarkup(text);
  return marker === "" && quotes.includes(">") && quotes.length === text.length;
}

/** The quotes of a line one blockquote level out: `"> > "` becomes `"> "`. */
export function outerQuotes(quotes: string): string {
  return quotes.slice(0, Math.max(0, quotes.lastIndexOf(">")));
}
