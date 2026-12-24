import type {
  ChangeSpec,
  EditorState,
  Line,
  SelectionRange,
  Transaction,
} from "@codemirror/state";
import { indentString, getIndentUnit } from "@codemirror/language";
import {
  lineMarkup,
  quoteMarks,
  splitIndent,
} from "../../markdown/list-markup";
import { width } from "./item-lines";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/** The cursor's line is plain quote text: Tab changes quote levels (BH-058). */
export function onPlainQuote(state: EditorState): boolean {
  const { text } = state.doc.lineAt(state.selection.main.head);
  const { quotes, marker } = lineMarkup(text);
  return marker === "" && quotes.includes(">");
}

/**
 * The lines a selection touches. `withEndLine` keeps the line it only ends
 * before, as changing quote levels does in Obsidian.
 */
export function rangeLines(
  state: EditorState,
  { from, to, empty }: SelectionRange,
  { withEndLine = false } = {},
): Line[] {
  const end = state.doc.lineAt(to);
  const isOnlyReached = !empty && to === end.from && !withEndLine;
  const last = isOnlyReached ? end.number - 1 : end.number;
  const lines: Line[] = [];
  for (let n = state.doc.lineAt(from).number; n <= last; n++) {
    lines.push(state.doc.line(n));
  }
  return lines;
}

/** Every line any selection touches to change quote levels, once each. */
function quoteLines(state: EditorState): Line[] {
  const lines = state.selection.ranges.flatMap((range) =>
    rangeLines(state, range, { withEndLine: true }),
  );
  return [...new Map(lines.map((line) => [line.number, line])).values()];
}

function changeQuotes(
  target: Target,
  changes: ChangeSpec[],
  userEvent: string,
): boolean {
  if (changes.length > 0 && !target.state.readOnly) {
    target.dispatch(
      target.state.update({ changes, scrollIntoView: true, userEvent }),
    );
  }
  return true;
}

/**
 * Put every selected quote line one level deeper, with ` >` after its last
 * marker, as in Obsidian (BH-058).
 */
export function nestQuote(target: Target): boolean {
  const changes = quoteLines(target.state).flatMap((line) => {
    const { end } = quoteMarks(line.text);
    return end ? [{ from: line.from + end, insert: " >" }] : [];
  });
  return changeQuotes(target, changes, "input.indent");
}

/** Take the last marker off every selected line quoted twice or more. */
export function unnestQuotes(target: Target): boolean {
  const changes = quoteLines(target.state).flatMap((line) => {
    const { depth, end } = quoteMarks(line.text);
    if (depth < 2) {
      return [];
    }
    const space = line.text[end] === " " ? 1 : 0;
    return [{ from: line.from + end - 1, to: line.from + end + space }];
  });
  return changeQuotes(target, changes, "delete.quote");
}

/**
 * What Shift+Tab takes from a line that is not a list item: the white space
 * before its first `>`, or else one indent step, counted after its markers.
 */
export function outdentText(
  state: EditorState,
  line: Line,
): ChangeSpec | undefined {
  const before = /^[ \t]+(?=>)/u.exec(line.text)?.[0];
  const { quote, indent } = splitIndent(line.text);
  if (quote && before) {
    return { from: line.from, to: line.from + before.length };
  }
  if (!indent) {
    return undefined;
  }
  const from = line.from + quote.length;
  const columns = Math.max(0, width(state, indent) - getIndentUnit(state));
  return {
    from,
    to: from + indent.length,
    insert: indentString(state, columns),
  };
}
