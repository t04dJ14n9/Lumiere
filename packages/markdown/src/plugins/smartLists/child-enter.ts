import { EditorSelection } from "@codemirror/state";
import type { EditorState, Line, Transaction } from "@codemirror/state";
import { foldedRanges } from "@codemirror/language";
import {
  isThematicBreakLine,
  lineMarkup,
  textStart,
} from "../../markdown/list-markup";
import { inLiteralBlock } from "../../markdown/literal-blocks";
import { nextLinePrefix } from "./item-enter";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/**
 * Enter at the end of an item with sub-items, as in Obsidian: the new item is
 * the first of them, or, while they are folded away, the item's next sibling
 * after them.
 */
export function enterBesideChildren(target: Target): boolean {
  const { state } = target;
  const range = state.selection.main;
  if (state.readOnly || state.selection.ranges.length > 1 || !range.empty) {
    return false;
  }
  const line = state.doc.lineAt(range.head);
  if (range.head !== line.to || !isFilledItem(state, line)) {
    return false;
  }
  const fold = foldAt(state, line.to);
  const at = fold ?? line.to;
  const prefix =
    fold === undefined ? childPrefix(state, line) : nextLinePrefix(line.text);
  if (prefix === undefined) {
    return false;
  }
  const insert = state.lineBreak + prefix;
  target.dispatch(
    state.update({
      changes: { from: at, insert },
      selection: EditorSelection.cursor(at + insert.length),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

function isFilledItem(state: EditorState, line: Line): boolean {
  return (
    lineMarkup(line.text).marker !== "" &&
    line.text.slice(textStart(line.text)).trim() !== "" &&
    !isThematicBreakLine(line.text) &&
    !inLiteralBlock(state, line.from + line.text.search(/\S/u))
  );
}

/** Where the fold starting at `pos` ends, if one does. */
function foldAt(state: EditorState, pos: number): number | undefined {
  let end: number | undefined;
  foldedRanges(state).between(pos, pos, (from, to) => {
    if (from === pos) {
      end = to;
    }
  });
  return end;
}

/** The markup of a sub-item, if the next non-blank line is one. */
function childPrefix(state: EditorState, line: Line): string | undefined {
  let n = line.number + 1;
  while (n <= state.doc.lines && /^[\s>]*$/u.test(state.doc.line(n).text)) {
    n++;
  }
  if (n > state.doc.lines) {
    return undefined;
  }
  const own = lineMarkup(line.text).quotes;
  const { quotes, marker, task } = lineMarkup(state.doc.line(n).text);
  const isChild =
    /[ \t]$/u.test(marker) &&
    quoteDepth(quotes) === quoteDepth(own) &&
    level(quotes) > level(own);
  return isChild ? quotes + marker + (task ? "[ ] " : "") : undefined;
}

function quoteDepth(quotes: string): number {
  return quotes.split(">").length - 1;
}

/**
 * The nesting level Obsidian reads from indentation: one per tab or four
 * spaces, so an item indented by less is not a sub-item here.
 */
function level(quotes: string): number {
  const afterMarkers = quotes.slice(quotes.lastIndexOf(">") + 1);
  // The space that separates `>` from the content is not indentation.
  const indent = quotes.includes(">")
    ? afterMarkers.replace(/^ /u, "")
    : afterMarkers;
  return indent.match(/\t| {4}/gu)?.length ?? 0;
}
