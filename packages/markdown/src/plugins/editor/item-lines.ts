import type { EditorState, Line } from "@codemirror/state";
import { isEmptyQuote, lineMarkup } from "../../markdown/list-markup";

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
 * The lines from the item's marker line to the last one nested under it.
 * `indentOf` gives a line's indent, or undefined outside the item's quotes.
 * A deeper line is nested; after a blank line it must reach the item's text,
 * as CommonMark has it.
 */
function nestedLines(
  state: EditorState,
  line: Line,
  own: number,
  indentOf: (text: string) => number | "blank" | undefined,
): [number, number] {
  const textColumn = own + markerWidth(line.text);
  let last = line.number;
  let needed = own + 1;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const indent = indentOf(state.doc.line(n).text);
    if (indent === "blank") {
      needed = textColumn;
      continue;
    }
    if (indent === undefined || indent < needed) {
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
export function isQuoteListLine(text: string): boolean {
  const { quotes, marker } = lineMarkup(text);
  return marker !== "" && quotes.includes(">");
}

/**
 * Nest indent under a blockquote: columns after `>` beyond the single
 * separator space before the list marker (`> -` → 0; `>   -` → 2).
 */
export function quoteListNestIndent(
  state: EditorState,
  quotes: string,
): number {
  const gt = quotes.lastIndexOf(">");
  return gt < 0 ? 0 : Math.max(0, width(state, quotes.slice(gt + 1)) - 1);
}

/** Quote-list item + deeper nest under the same `>` prefix (BH-057). */
export function quoteItemLines(
  state: EditorState,
  line: Line,
): [number, number] {
  const { quotes } = lineMarkup(line.text);
  const gt = quotes.lastIndexOf(">");
  const prefix = quotes.slice(0, gt + 1);
  const own = quoteListNestIndent(state, quotes);
  return nestedLines(state, line, own, (text) => {
    const next = lineMarkup(text);
    const nextGt = next.quotes.lastIndexOf(">");
    if (nextGt < 0 || next.quotes.slice(0, nextGt + 1) !== prefix) {
      return undefined;
    }
    return isEmptyQuote(text)
      ? "blank"
      : quoteListNestIndent(state, next.quotes);
  });
}
