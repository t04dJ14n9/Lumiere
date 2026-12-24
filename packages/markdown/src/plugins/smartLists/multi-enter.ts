/**
 * Enter and Shift+Enter with several carets, as in Obsidian 1.16.2: the list,
 * task or quote continues at every caret, or at none.
 */
import { EditorSelection } from "@codemirror/state";
import type {
  EditorState,
  Line,
  SelectionRange,
  Transaction,
} from "@codemirror/state";
import { insertNewlineAndIndent } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import {
  continuationPrefix,
  isThematicBreakLine,
  lineMarkup,
  outerQuotes,
  softBreakPrefix,
  splitIndent,
  textStart,
} from "../../markdown/list-markup";
import { isPastComment, literalBlockAt } from "../../markdown/literal-blocks";
import { nextLinePrefix } from "./item-enter";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

const STARTS_ITEM = /^(?:[-*+]|\d+[.)]) /u;

/**
 * A line's prefix: `lead` (indentation and quotes), then, on an item, its
 * marker with one space and its task box with one more. `length` covers both.
 */
function prefixOf(text: string) {
  const { quotes, marker, task } = lineMarkup(text);
  const bullet = marker.trimEnd();
  // A marker needs a space after it, and `- - -` is a rule, not an item.
  if (!marker.startsWith(`${bullet} `) || isThematicBreakLine(text)) {
    return { lead: quotes, isItem: false, length: quotes.length };
  }
  // Further spaces belong to the item's text, and then so does a box.
  const hasBox = marker === `${bullet} ` && task.charAt(3) === " ";
  const length = quotes.length + bullet.length + 1 + (hasBox ? 4 : 0);
  return { lead: quotes, isItem: true, length };
}

/** A lone caret after its line's prefix, which the next line can repeat. */
function isEligible(state: EditorState, range: SelectionRange): boolean {
  const line = state.doc.lineAt(range.head);
  const { length } = prefixOf(line.text);
  return range.empty && length > 0 && range.head - line.from >= length;
}

/**
 * The item a line with no marker continues: the nearest one above whose
 * continuation lines start as this line does, in the same quotes.
 */
function continuedItemLine(state: EditorState, line: Line): string | undefined {
  const { lead } = prefixOf(line.text);
  for (let n = line.number - 1; n >= 1; n--) {
    const { text } = state.doc.line(n);
    if (prefixOf(text).isItem && continuationPrefix(text) === lead) {
      return text;
    }
    // A line that starts further left ends what an item above could hold.
    if (textStart(text) < lead.length) {
      break;
    }
  }
  return undefined;
}

/**
 * Enter on an item or quoted line with no text adds none: an indented one
 * loses a step, an item its marker, and a quoted line a quote level.
 */
function leaveEmpty(
  state: EditorState,
  line: Line,
  { isContinuation, hasCaretAbove }: Record<string, boolean>,
) {
  const { quote, indent } = splitIndent(line.text);
  const body = line.text.slice(quote.length + indent.length);
  const replace = (from: number, insert: string) => ({
    changes: { from, to: line.to, insert },
    range: EditorSelection.cursor(from + insert.length),
  });
  if (isContinuation) {
    return replace(line.from, quote);
  }
  if (indent) {
    const outdented = indent.replace(/(?:\t| {1,4})$/u, "");
    return replace(line.from, quote + outdented + body);
  }
  if (body) {
    return replace(line.from, quote);
  }
  const outer = outerQuotes(lineMarkup(line.text).quotes);
  // Under an identical line, both lose the level and no line is added.
  const above = line.number > 1 ? state.doc.line(line.number - 1) : undefined;
  const takesAbove = above?.text === line.text && !hasCaretAbove;
  return replace(
    takesAbove ? above.from : line.from,
    outer + state.lineBreak + outer,
  );
}

/** A new item or quoted line at the caret. */
function continueAt(
  state: EditorState,
  head: number,
  item: string | undefined,
) {
  const line = state.doc.lineAt(head);
  let to = head;
  let prefix = prefixOf(line.text).lead;
  if (item !== undefined) {
    const after = line.text.slice(head - line.from);
    const spaces = /^[ \t>]*/u.exec(after)![0];
    to = head + spaces.length;
    // Text that brings its own marker gets no second one.
    prefix = STARTS_ITEM.test(after.slice(spaces.length))
      ? prefixOf(item).lead
      : nextLinePrefix(item);
  }
  const insert = state.lineBreak + prefix;
  return {
    changes: { from: head, to, insert },
    range: EditorSelection.cursor(head + insert.length),
  };
}

function continueEach(target: Target): void {
  const { state } = target;
  const { ranges } = state.selection;
  const caretLines = new Set(
    ranges.map((range) => state.doc.lineAt(range.head).number),
  );
  const emptied = new Set<number>();
  const changes = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head);
    const { isItem, length } = prefixOf(line.text);
    const item = isItem ? line.text : continuedItemLine(state, line);
    if (line.text.slice(length).trim() !== "") {
      return continueAt(state, range.head, item);
    }
    // Two carets on one empty line leave it once.
    if (emptied.has(line.number)) {
      return { range: EditorSelection.cursor(line.to) };
    }
    emptied.add(line.number);
    return leaveEmpty(state, line, {
      isContinuation: !isItem && item !== undefined,
      hasCaretAbove: caretLines.has(line.number - 1),
    });
  });
  target.dispatch(
    state.update(changes, { scrollIntoView: true, userEvent: "input" }),
  );
}

/** Whether the line is code, math, a table or other text Enter only breaks. */
function onPlainBreakLine(state: EditorState, head: number): boolean {
  const line = state.doc.lineAt(head);
  const start = line.from + line.text.search(/\S|$/u);
  const literal = literalBlockAt(state, start);
  if (literal && !isPastComment(state, literal, head)) {
    return true;
  }
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(start, 1);
  while (node && node.name !== "Table") {
    node = node.parent;
  }
  return node !== null;
}

function hasSeveralCarets({ readOnly, selection }: EditorState): boolean {
  return !readOnly && selection.ranges.length > 1;
}

/**
 * Shift+Enter: every caret breaks its line keeping the quotes and lining up
 * with the item's text, or, if one cannot, all break with no indentation.
 */
export function softBreakAtEveryCaret(target: Target): boolean {
  const { state } = target;
  if (!hasSeveralCarets(state)) {
    return false;
  }
  const isAligned = state.selection.ranges.every((r) => isEligible(state, r));
  const changes = isAligned
    ? state.changeByRange((range) => {
        const prefix = softBreakPrefix(state.doc.lineAt(range.head).text);
        const insert = state.lineBreak + prefix;
        return {
          changes: { from: range.head, insert },
          range: EditorSelection.cursor(range.head + insert.length),
        };
      })
    : state.replaceSelection(state.lineBreak);
  target.dispatch(
    state.update(changes, { scrollIntoView: true, userEvent: "input" }),
  );
  return true;
}

/**
 * Enter: a new item at every caret, unless one of them is a selection or not
 * after a list or quote prefix, when all get a plain line break.
 */
export function enterAtEveryCaret(target: Target): boolean {
  const { state } = target;
  if (!hasSeveralCarets(state)) {
    return false;
  }
  if (onPlainBreakLine(state, state.selection.main.head)) {
    return softBreakAtEveryCaret(target);
  }
  if (state.selection.ranges.every((range) => isEligible(state, range))) {
    continueEach(target);
    return true;
  }
  return insertNewlineAndIndent(target);
}
