import type { EditorState, Line } from "@codemirror/state";
import { indentUnit } from "@codemirror/language";
import {
  isEmptyQuote,
  isThematicBreakLine,
  lineMarkup,
  listLevel,
  splitIndent,
} from "../../markdown/list-markup";
import { inLiteralBlock } from "../../markdown/literal-blocks";

export function width(state: EditorState, text: string): number {
  const space = /^\s*/.exec(text)?.[0] ?? "";
  let column = 0;
  for (const char of space) {
    column =
      char === "\t"
        ? column + state.tabSize - (column % state.tabSize)
        : column + 1;
  }
  return column;
}

/**
 * The line's nesting level. Indenting with spaces, a level is no wider than
 * the step Tab adds.
 */
function levelOf(state: EditorState, text: string): number {
  const unit = state.facet(indentUnit);
  const spaces = unit.startsWith(" ") ? Math.min(unit.length, 4) : 4;
  return listLevel(splitIndent(text).indent, spaces);
}

/** The list item on `line` and its nested lines, as a line-number range. */
export function itemLines(state: EditorState, line: Line): [number, number] {
  if (isQuoteListLine(line.text)) {
    return quoteItemLines(state, line);
  }
  return nestedLines(state, line, width(state, line.text), (text) =>
    text.trim() === "" ? "blank" : width(state, text),
  );
}

/**
 * Whether the line is an item beside or above the one of level `level`, and so
 * not nested in it. `inQuote` says whether that one is in a quote: a quoted
 * line under one that is not is part of its text.
 */
function endsItem(
  state: EditorState,
  line: Line,
  { level, inQuote }: { level: number; inQuote: boolean },
): boolean {
  const { quotes, marker } = lineMarkup(line.text);
  return (
    marker !== "" &&
    quotes.includes(">") === inQuote &&
    !isThematicBreakLine(line.text) &&
    levelOf(state, line.text) <= level &&
    !inLiteralBlock(state, line.from + quotes.length)
  );
}

/**
 * The lines from the item's marker line to the last one nested under it.
 * `indentOf` gives a line's indent, or undefined outside the item's quotes.
 * A deeper line is nested; after a blank line it must reach the item's text,
 * as CommonMark has it. An item must be of a higher level too.
 */
function nestedLines(
  state: EditorState,
  line: Line,
  own: number,
  indentOf: (text: string) => number | "blank" | undefined,
): [number, number] {
  const textColumn = own + markerWidth(line.text);
  const item = {
    level: levelOf(state, line.text),
    inQuote: isQuoteListLine(line.text),
  };
  let last = line.number;
  let needed = own + 1;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const current = state.doc.line(n);
    const indent = indentOf(current.text);
    if (indent === "blank") {
      needed = textColumn;
      continue;
    }
    const isOutside = indent === undefined || indent < needed;
    if (isOutside || endsItem(state, current, item)) {
      break;
    }
    needed = own + 1;
    last = n;
  }
  return [line.number, last];
}

/** The columns from an item's marker to its text. */
function markerWidth(text: string): number {
  const { quotes } = lineMarkup(text);
  const [, marker = "", space = ""] =
    /^([-*+]|\d+[.)])([ \t]*)/u.exec(text.slice(quotes.length)) ?? [];
  return marker.length + (space.length <= 4 ? space.length || 1 : 1);
}

/** True when the line is a list/task under blockquote markup (`> - …`). */
function isQuoteListLine(text: string): boolean {
  const { quotes, marker } = lineMarkup(text);
  return marker !== "" && quotes.includes(">");
}

/** Quote-list item + deeper nest under the same `>` prefix (BH-057). */
function quoteItemLines(state: EditorState, line: Line): [number, number] {
  const { quotes } = lineMarkup(line.text);
  const gt = quotes.lastIndexOf(">");
  const prefix = quotes.slice(0, gt + 1);
  const nest = (text: string) => width(state, splitIndent(text).indent);
  const own = nest(line.text);
  return nestedLines(state, line, own, (text) => {
    const next = lineMarkup(text);
    const nextGt = next.quotes.lastIndexOf(">");
    if (nextGt < 0 || next.quotes.slice(0, nextGt + 1) !== prefix) {
      return undefined;
    }
    return isEmptyQuote(text) ? "blank" : nest(text);
  });
}

/** Blocks that end a list when they start unindented. */
const ENDS_LIST = /^(?:#{1,6}(?:\s|$)|>|```|~~~)/u;

/**
 * Whether an earlier item of the same list sits at the level of the item on
 * `line`, within the same quotes: the one it would be indented under.
 */
export function hasPreviousSibling(state: EditorState, line: Line): boolean {
  const { quotes } = lineMarkup(line.text);
  const prefix = quotes.slice(0, quotes.lastIndexOf(">") + 1);
  const unquoted = (text: string) =>
    prefix === "" ? text : text.slice(prefix.length).replace(/^ /u, "");
  const own = levelOf(state, line.text);
  for (let n = line.number - 1; n >= 1; n--) {
    const current = state.doc.line(n).text;
    if (!current.startsWith(prefix)) {
      break;
    }
    const text = unquoted(current);
    if (text.trim() === "") {
      continue;
    }
    const { quotes: nested, marker } = lineMarkup(text);
    // An item in a quote of its own belongs to that quote's list.
    const isItem =
      marker !== "" && !nested.includes(">") && !isThematicBreakLine(text);
    if (isItem) {
      // A lower level is the parent: the list starts here.
      const level = levelOf(state, current);
      if (level <= own) {
        return level === own;
      }
      continue;
    }
    // An unindented paragraph after a blank line is outside the list.
    const startsBlock =
      n === 1 || unquoted(state.doc.line(n - 1).text).trim() === "";
    if (width(state, text) === 0 && (startsBlock || ENDS_LIST.test(text))) {
      break;
    }
  }
  return false;
}
