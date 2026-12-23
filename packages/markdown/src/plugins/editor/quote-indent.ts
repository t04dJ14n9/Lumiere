import { indentLess } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorState, Line, Transaction } from "@codemirror/state";
import { lineMarkup, outerQuotes } from "../../markdown/list-markup";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

function isCalloutOpener(text: string, quotes: string): boolean {
  return /^\[![^\]\n]+\][+-]?(?:\s|$)/.test(text.slice(quotes.length));
}

/** Quote-prefixed line with no list/task marker. */
function plainQuoteLine(text: string): boolean {
  const { quotes, marker, task } = lineMarkup(text);
  return marker === "" && task === "" && quotes.includes(">");
}

/** The cursor's line is plain quote text: Tab changes quote levels (BH-058). */
export function onPlainQuote(state: EditorState): boolean {
  return plainQuoteLine(state.doc.lineAt(state.selection.main.head).text);
}

/** The lines the selections touch, without one a selection only ends before. */
function selectedLines(state: EditorState): Line[] {
  const numbers = new Set<number>();
  for (const { from, to, empty } of state.selection.ranges) {
    const end = state.doc.lineAt(to);
    const last = !empty && to === end.from ? end.number - 1 : end.number;
    for (let n = state.doc.lineAt(from).number; n <= last; n++) {
      numbers.add(n);
    }
  }
  return [...numbers].map((n) => state.doc.line(n));
}

function quoteDepth(text: string): number {
  return lineMarkup(text).quotes.split(">").length - 1;
}

/** New markers for one line: `to` is where its text starts. */
interface Requote {
  lineFrom: number;
  from: number;
  to: number;
  insert: string;
}

/**
 * The line's markers written `depth` levels deep, as `> ` each. Indentation
 * before them and text after their one separating space stay.
 */
function requote(line: Line, depth: number): Requote {
  const { quotes } = lineMarkup(line.text);
  const last = quotes.lastIndexOf(">") + 1;
  const end = line.text[last] === " " ? last + 1 : last;
  // A bare marker gets no trailing space.
  const separator = last < line.text.length ? " " : "";
  return {
    lineFrom: line.from,
    from: line.from + quotes.indexOf(">"),
    to: line.from + end,
    insert: Array<string>(depth).fill(">").join(" ") + separator,
  };
}

/** Rewrite line markers, keeping carets and selections on their text. */
function applyRequotes(
  target: Target,
  requotes: Requote[],
  userEvent: string,
): void {
  if (requotes.length === 0) {
    return;
  }
  const { state } = target;
  const changes = state.changes(requotes);
  const ranges = state.selection.ranges.map((range) => {
    // A caret among the markers goes to the text.
    const inMarkers = requotes.find(
      ({ lineFrom, to }) =>
        range.empty && range.head >= lineFrom && range.head < to,
    );
    const onText = inMarkers ? EditorSelection.cursor(inMarkers.to) : range;
    return onText.map(changes, 1);
  });
  target.dispatch(
    state.update({
      changes,
      selection: EditorSelection.create(ranges, state.selection.mainIndex),
      scrollIntoView: true,
      userEvent,
    }),
  );
}

/**
 * Nest every selected quote line one level, as in Obsidian (BH-058). A callout
 * opener stays when it is the only line: alone it would leave its body.
 */
export function nestQuote(target: Target): boolean {
  const { state } = target;
  if (state.readOnly) {
    return false;
  }
  const lines = selectedLines(state);
  const requotes = lines.flatMap((line) => {
    const depth = quoteDepth(line.text);
    const { quotes } = lineMarkup(line.text);
    const staysWithBody =
      lines.length === 1 && isCalloutOpener(line.text, quotes);
    return depth > 0 && !staysWithBody ? [requote(line, depth + 1)] : [];
  });
  applyRequotes(target, requotes, "input.indent");
  return true;
}

/** Take one level off every selected line that is nested in two or more. */
function unnestQuotes(target: Target): void {
  const requotes = selectedLines(target.state).flatMap((line) => {
    const depth = quoteDepth(line.text);
    return depth > 1 ? [requote(line, depth - 1)] : [];
  });
  applyRequotes(target, requotes, "delete.quote");
}

/** Remove one blockquote level (BH-056 / BH-058 Shift+Tab). */
export function unwrapQuote(target: Target): boolean {
  const { state } = target;
  const line = state.doc.lineAt(state.selection.main.head);
  const { quotes } = lineMarkup(line.text);
  if (!quotes.includes(">")) {
    return false;
  }
  const outer = outerQuotes(quotes);
  const rest = line.text.slice(quotes.length);
  const insert = outer + rest;
  target.dispatch(
    state.update({
      changes: { from: line.from, to: line.to, insert },
      selection: { anchor: line.from + outer.length },
      scrollIntoView: true,
      userEvent: "delete.quote",
    }),
  );
  return true;
}

/**
 * Shift+Tab on plain quote (BH-058). A lone caret unwraps one level, but leaves
 * a callout opener. Selections lose a level only while the cursor's line keeps
 * one; with that line one level deep they outdent instead, as in Obsidian.
 */
export function outdentPlainQuote(target: Target): boolean {
  const { state } = target;
  const line = state.doc.lineAt(state.selection.main.head);
  if (state.selection.ranges.length === 1 && state.selection.main.empty) {
    if (!isCalloutOpener(line.text, lineMarkup(line.text).quotes)) {
      unwrapQuote(target);
    }
  } else if (quoteDepth(line.text) <= 1) {
    indentLess(target);
  } else if (!state.readOnly) {
    const lines = selectedLines(state);
    const { quotes } = lineMarkup(line.text);
    if (lines.length > 1 || !isCalloutOpener(line.text, quotes)) {
      unnestQuotes(target);
    }
  }
  return true;
}
