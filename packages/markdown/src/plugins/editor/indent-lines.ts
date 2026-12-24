import type { ChangeSpec, EditorState, Line } from "@codemirror/state";
import type { Transaction } from "@codemirror/state";
import {
  foldedRanges,
  getIndentUnit,
  indentString,
  indentUnit,
} from "@codemirror/language";
import { inLiteralBlock, literalBlockAt } from "../../markdown/literal-blocks";
import {
  isEmptyQuote,
  isThematicBreakLine,
  lineMarkup,
  quoteMarks,
  splitIndent,
} from "../../markdown/list-markup";
import { renumberAround } from "../../markdown/ordered-lists";
import { smartListsOn } from "../../markdown/smart-lists";
import { hasPreviousSibling, itemLines, width } from "./item-lines";
import { outdentText, rangeLines } from "./quote-indent";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/** One key press: each line it reaches and that line's change, if any. */
interface Press {
  state: EditorState;
  /** 1 for Tab, -1 for Shift+Tab. */
  direction: 1 | -1;
  moves: Map<number, ChangeSpec | undefined>;
}

export function isListItem(state: EditorState, line: Line): boolean {
  const { quote, indent } = splitIndent(line.text);
  return (
    lineMarkup(line.text).marker !== "" &&
    !isThematicBreakLine(line.text) &&
    !inLiteralBlock(state, line.from + quote.length + indent.length)
  );
}

/**
 * After a quote marker a tab is two columns, too few for an item to nest under
 * a numbered one (`1. ` is three), so a numbered item in a quote, or one going
 * under a numbered item, is indented with spaces.
 */
function needsSpaces(state: EditorState, line: Line): boolean {
  const { quotes, marker } = lineMarkup(line.text);
  if (!quotes.includes(">")) {
    return false;
  }
  if (/^\d/u.test(marker)) {
    return true;
  }
  const { depth } = quoteMarks(line.text);
  const indented = width(state, splitIndent(line.text).indent);
  for (let n = line.number - 1; n >= 1; n--) {
    const { text } = state.doc.line(n);
    const above = lineMarkup(text);
    if (!above.quotes.includes(">")) {
      return false;
    }
    // It nests under the nearest item that is not itself nested deeper, by
    // indentation or in a quote of its own.
    const isDeeper =
      quoteMarks(text).depth > depth ||
      width(state, splitIndent(text).indent) > indented;
    if (above.marker && !isDeeper) {
      return /^\d/u.test(above.marker);
    }
  }
  return false;
}

/** The line indented `columns` further, or less, after its quote markers. */
function shifted(
  state: EditorState,
  line: Line,
  { columns, asSpaces }: { columns: number; asSpaces: boolean },
): ChangeSpec | undefined {
  const { quote, indent } = splitIndent(line.text);
  const to = Math.max(0, width(state, indent) + columns);
  const next = asSpaces ? " ".repeat(to) : indentString(state, to);
  if (next === indent) {
    return undefined;
  }
  const separator = quote.endsWith(">") && next ? " " : "";
  const from = line.from + quote.length;
  return { from, to: from + indent.length, insert: separator + next };
}

/** Where Tab's step goes on a line that is no list item: after its quotes. */
function textIndentAt(state: EditorState, line: Line): number {
  const block = literalBlockAt(state, line.from);
  // In a code block outside any quote, a leading `>` is code.
  if (block && !splitIndent(state.doc.lineAt(block.from).text).quote) {
    return line.from;
  }
  return line.from + splitIndent(line.text).quote.length;
}

/** A line that is no list item moves alone. */
function moveText({ state, direction, moves }: Press, line: Line): void {
  if (moves.has(line.number)) {
    return;
  }
  moves.set(
    line.number,
    direction > 0
      ? { from: textIndentAt(state, line), insert: state.facet(indentUnit) }
      : outdentText(state, line),
  );
}

/** Whether a fold that starts above the line hides it. */
function isFolded(state: EditorState, line: Line): boolean {
  const fold = foldedRanges(state).iter(line.from);
  return fold.value !== null && fold.from < line.from;
}

/**
 * The lines that stay under a selection ending on line `end`, as in Obsidian:
 * each sub-item starting below it, with its own, unless folded away.
 */
function heldLines(
  state: EditorState,
  [first, last]: [number, number],
  end: number,
): Set<number> {
  const held = new Set<number>();
  for (let n = Math.max(first, end) + 1; n <= last; n++) {
    const line = state.doc.line(n);
    if (held.has(n) || !isListItem(state, line) || isFolded(state, line)) {
      continue;
    }
    const [from, to] = itemLines(state, line);
    for (let m = from; m <= to; m++) {
      held.add(m);
    }
  }
  return held;
}

/**
 * An item moves one step with everything nested in it, each line at most
 * once and by its own indentation. A selection ending on line `selectionEnd`
 * leaves the sub-items below it.
 */
function moveItem(
  press: Press,
  line: Line,
  selectionEnd = press.state.doc.lines,
): void {
  const { state, direction, moves } = press;
  if (moves.has(line.number)) {
    return;
  }
  const columns = direction * getIndentUnit(state);
  // An item that cannot move out keeps its children where they are too.
  const isAlone =
    !state.facet(smartListsOn) ||
    (direction < 0 && splitIndent(line.text).indent === "");
  const span: [number, number] = isAlone
    ? [line.number, line.number]
    : itemLines(state, line);
  const held = heldLines(state, span, selectionEnd);
  const shift = { columns, asSpaces: needsSpaces(state, line) };
  for (let n = span[0]; n <= span[1]; n++) {
    const current = state.doc.line(n);
    if (!held.has(n) && !moves.has(n) && !isEmptyQuote(current.text)) {
      moves.set(n, shifted(state, current, shift));
    }
  }
}

/**
 * Whether Tab leaves the item where it is: with no sibling above it, moving
 * in would skip a level, or make the list a code block.
 */
function lacksSibling({ state, direction }: Press, line: Line): boolean {
  return (
    direction > 0 &&
    state.facet(smartListsOn) &&
    !hasPreviousSibling(state, line)
  );
}

function moveCaretLine(press: Press, line: Line): void {
  if (!isListItem(press.state, line)) {
    moveText(press, line);
  } else if (!lacksSibling(press, line)) {
    moveItem(press, line);
  }
}

/** A selection whose first item cannot move in moves nothing, as in Obsidian. */
function moveSelected(press: Press, lines: Line[]): void {
  const first = lines.find((line) => isListItem(press.state, line));
  if (first && lacksSibling(press, first)) {
    return;
  }
  const end = lines.at(-1)!.number;
  for (const line of lines) {
    if (!isListItem(press.state, line)) {
      moveText(press, line);
    } else {
      // Shift+Tab takes the sub-items along, selected or not.
      moveItem(press, line, press.direction > 0 ? end : undefined);
    }
  }
}

/**
 * Tab (`direction` 1) or Shift+Tab (-1) on lines that are not quote levels:
 * every caret's list item moves with its sub-items, other lines alone, and,
 * with Smart lists on, the ordered lists left and joined count on again. All
 * one change.
 */
export function indentLines(target: Target, direction: 1 | -1): boolean {
  const { state } = target;
  const press: Press = { state, direction, moves: new Map() };
  for (const range of state.selection.ranges) {
    const lines = rangeLines(state, range);
    if (range.empty) {
      moveCaretLine(press, lines[0]!);
    } else {
      moveSelected(press, lines);
    }
  }
  const moved = [...press.moves].filter(([, change]) => change);
  if (moved.length === 0) {
    return true;
  }
  let changes = state.changes(moved.map(([, change]) => change!));
  // Numbering is part of Smart lists: without it only the moved lines change.
  if (state.facet(smartListsOn)) {
    const indented = state.update({ changes }).state;
    const numbers = renumberAround(
      indented.doc,
      new Set(moved.map(([line]) => line)),
      state.tabSize,
      (pos) => inLiteralBlock(indented, pos),
    );
    changes = changes.compose(indented.changes(numbers));
  }
  target.dispatch(
    state.update({
      changes,
      selection: state.selection.map(changes, 1),
      scrollIntoView: true,
      userEvent: direction > 0 ? "input.indent" : "delete.dedent",
    }),
  );
  return true;
}
