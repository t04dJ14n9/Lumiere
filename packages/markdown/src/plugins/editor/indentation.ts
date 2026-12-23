import type { ChangeSpec, EditorState, Transaction } from "@codemirror/state";
import { getIndentUnit, indentString } from "@codemirror/language";
import { indentLess, indentMore } from "@codemirror/commands";
import { renumberAround } from "../../markdown/ordered-lists";
import { inLiteralBlock } from "../../markdown/literal-blocks";
import {
  isEmptyQuote,
  lineMarkup,
  textStart,
} from "../../markdown/list-markup";
import {
  hasPreviousSibling,
  isQuoteListLine,
  itemLines,
  quoteItemLines,
  quoteListNestIndent,
  width,
} from "./item-lines";
import {
  nestQuote,
  onPlainQuote,
  outdentPlainQuote,
  unwrapQuote,
} from "./quote-indent";
import { onFootnoteDefinitionLine } from "./footnote-unwrap";
import {
  onQuotedSetextHeading,
  refuseQuotedSetextUnwrap,
} from "./setext-quote-indent";
import { onLinkReferenceDefinitionLine } from "./linkref-indent";
import { unwrapLeadingMarkers, unwrapListMarker } from "./heading-unwrap";
import { onSetextHeading } from "./setext-indent";
import { onPlainAtxHeading, onQuotedAtxHeading } from "./atx-indent";
import { onFenceLine, onQuotedFenceLine } from "./fence-indent";
import { onMathFence, onQuotedMathFence } from "./math-indent";
import { onThematicBreak, onQuotedThematicBreak } from "./thematic-indent";
import { caretOnLiteralLine } from "./literal-lines";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

const listItem = /^\s*(?:[-*+]|\d+[.)])(?:\s|$)/;

function reindent(target: Target, delta: number): boolean {
  const { state } = target;
  const line = state.doc.lineAt(state.selection.main.head);
  if (isQuoteListLine(line.text)) {
    return reindentQuoteList(target, delta);
  }
  // An item that cannot move out keeps its children where they are too.
  if (delta < 0 && width(state, line.text) === 0) {
    return true;
  }
  const [first, last] = itemLines(state, line);
  const unit = getIndentUnit(state);
  // Every line moves as far as the marker line can: an item nested by less than
  // a unit would otherwise leave its continuation lines behind.
  const shift = delta > 0 ? unit : -Math.min(unit, width(state, line.text));
  const changes: ChangeSpec[] = [];
  for (let n = first; n <= last; n++) {
    const current = state.doc.line(n);
    if (current.text.trim() === "") {
      continue;
    }
    const space = /^\s*/.exec(current.text)?.[0] ?? "";
    const next = Math.max(0, width(state, current.text) + shift);
    if (delta < 0 && space.length === 0) {
      continue;
    }
    changes.push({
      from: current.from,
      to: current.from + space.length,
      insert: indentString(state, next),
    });
  }
  if (changes.length === 0) {
    return true;
  }
  // As in Obsidian, ordered lists the item leaves or joins count on again.
  const indented = state.update({ changes }).state;
  const numbers = indented.changes(
    renumberAround(indented.doc, { first, last }, state.tabSize, (pos) =>
      inLiteralBlock(indented, pos),
    ),
  );
  target.dispatch(
    state.update({
      changes: state.changes(changes).compose(numbers),
      scrollIntoView: true,
      userEvent: delta > 0 ? "input.indent" : "delete.dedent",
    }),
  );
  return true;
}

/** Tab/Shift+Tab for quote-list: reindent spaces after `>` (BH-057). */
function reindentQuoteList(target: Target, delta: number): boolean {
  const { state } = target;
  const line = state.doc.lineAt(state.selection.main.head);
  const { quotes: own } = lineMarkup(line.text);
  if (delta < 0 && quoteListNestIndent(state, own) === 0) {
    return true;
  }
  const [first, last] = quoteItemLines(state, line);
  const unit = getIndentUnit(state);
  const shift =
    delta > 0 ? unit : -Math.min(unit, quoteListNestIndent(state, own));
  const changes: ChangeSpec[] = [];
  for (let n = first; n <= last; n++) {
    const current = state.doc.line(n);
    const { quotes } = lineMarkup(current.text);
    const gt = quotes.lastIndexOf(">");
    if (gt < 0 || isEmptyQuote(current.text)) {
      continue;
    }
    const nest = quoteListNestIndent(state, quotes);
    if (delta < 0 && nest === 0) {
      continue;
    }
    const nextNest = Math.max(0, nest + shift);
    const prefix = quotes.slice(0, gt + 1);
    // Spaces after `>` (not indentString/tabs): keeps list under quote valid
    // Markdown when useTabs is on (BH-051 sibling; Host GUI `>   -` not `>\t-`).
    const newQuotes = prefix + " ".repeat(nextNest + 1);
    changes.push({
      from: current.from,
      to: current.from + quotes.length,
      insert: newQuotes,
    });
  }
  if (changes.length === 0) {
    return true;
  }
  const indented = state.update({ changes }).state;
  const numbers = indented.changes(
    renumberAround(indented.doc, { first, last }, state.tabSize, (pos) =>
      inLiteralBlock(indented, pos),
    ),
  );
  target.dispatch(
    state.update({
      changes: state.changes(changes).compose(numbers),
      scrollIntoView: true,
      userEvent: delta > 0 ? "input.indent" : "delete.dedent",
    }),
  );
  return true;
}

function singleEmptyCaret(state: EditorState): boolean {
  const { ranges, main } = state.selection;
  return ranges.length === 1 && main.empty;
}

function onListItem(state: EditorState): boolean {
  if (!singleEmptyCaret(state)) {
    return false;
  }
  const text = state.doc.lineAt(state.selection.main.head).text;
  return listItem.test(text) || isQuoteListLine(text);
}

/**
 * The selection starts on a list item with no sibling above it, which Obsidian
 * does not indent: that would skip a level, or make the list a code block.
 */
function onFirstItem(state: EditorState): boolean {
  if (state.selection.ranges.length !== 1 || onPlainQuote(state)) {
    return false;
  }
  const line = state.doc.lineAt(state.selection.main.from);
  return (
    (listItem.test(line.text) || isQuoteListLine(line.text)) &&
    !hasPreviousSibling(state, line)
  );
}

/**
 * The state the no-op rules judge. They look at a lone caret, so a selection
 * within one quote line is judged by its cursor, and stays put like one.
 */
function guardState(state: EditorState): EditorState {
  const { ranges, main } = state.selection;
  const oneQuoteLine =
    ranges.length === 1 &&
    !main.empty &&
    onPlainQuote(state) &&
    state.doc.lineAt(main.from).number === state.doc.lineAt(main.to).number;
  return oneQuoteLine
    ? state.update({ selection: { anchor: main.head } }).state
    : state;
}

/** Tab: HR/fence/math-fence no-op (BH-088/089/090), list (BH-057), footnote-def no-op (BH-067), link-ref no-op (BH-069), quoted-setext no-op (BH-068), quoted-ATX no-op (BH-070), nest quote (BH-058), setext no-op (BH-066), plain ATX no-op (BH-087), else indentMore. */
export function indentTab(target: Target): boolean {
  if (caretOnLiteralLine(target.state)) {
    return indentMore(target);
  }
  if (onFirstItem(target.state)) {
    return true;
  }
  return indentMarkdownLine(target);
}

function indentMarkdownLine(target: Target): boolean {
  const state = guardState(target.state);
  // Before list: `- - -` / `* * *` look like list items but are thematic breaks;
  // indenting them into a CodeBlock destroys the HR (BH-088).
  if (onThematicBreak(state)) {
    return true;
  }
  // Fence opener/closer: indenting ≥4 spaces breaks the fence (BH-089).
  if (onFenceLine(state)) {
    return true;
  }
  // Display-math $$ fence: indenting ≥4 spaces breaks the fence (BH-090).
  if (onMathFence(state)) {
    return true;
  }
  // Quoted HR before list (`> - - -`) and nestQuote (`> ---`) (BH-096).
  if (onQuotedThematicBreak(state)) {
    return true;
  }
  if (onListItem(state)) {
    return reindent(target, 1);
  }
  // Footnote def (incl. quote-prefixed): no-op before nestQuote (BH-067).
  if (onFootnoteDefinitionLine(state)) {
    return true;
  }
  // Link ref def (incl. quote-prefixed): no-op before nestQuote (BH-069).
  if (onLinkReferenceDefinitionLine(state)) {
    return true;
  }
  if (onQuotedSetextHeading(state)) {
    return true; // BH-068: nestQuote would break the pair
  }
  // Quoted ATX before nestQuote — nesting `>` changes quote depth (BH-070).
  if (onQuotedAtxHeading(state)) {
    return true;
  }
  // Quoted fence before nestQuote — nesting `>` changes fence depth (BH-094).
  if (onQuotedFenceLine(state)) {
    return true;
  }
  // Quoted $$ before nestQuote — nesting `>` changes fence depth (BH-095).
  if (onQuotedMathFence(state)) {
    return true;
  }
  if (onPlainQuote(state)) {
    return nestQuote(target);
  }
  // Setext title/underline: no-op like callout openers — indenting one line alone
  // destroys SetextHeading (BH-066).
  if (onSetextHeading(state)) {
    return true;
  }
  // Plain ATX: same CodeBlock break under a hard-tab indent unit (BH-087).
  if (onPlainAtxHeading(state)) {
    return true;
  }
  return indentMore(target);
}

/** Shift+Tab: list, quoted-setext no-op (BH-068), unwrap quote, else indentLess. */
export function outdentTab(target: Target): boolean {
  if (caretOnLiteralLine(target.state)) {
    indentLess(target);
    return true;
  }
  if (onListItem(target.state)) {
    return reindent(target, -1);
  }
  if (onQuotedSetextHeading(guardState(target.state))) {
    return true; // BH-068: do not unwrap one `>`
  }
  if (onPlainQuote(target.state)) {
    return outdentPlainQuote(target);
  }
  indentLess(target);
  // Shift+Tab never moves focus out of the note, even with nothing to outdent.
  return true;
}

/** Backspace at list/quote/heading text start (BH-052–056, 061, 068, 071, 074, 083). */
export function outdentBackspace(target: Target): boolean {
  return !caretOnLiteralLine(target.state) && outdentMarkdownBackspace(target);
}

function outdentMarkdownBackspace(target: Target): boolean {
  const { state } = target;
  const range = state.selection.main;
  if (state.selection.ranges.length > 1 || !range.empty) {
    return false;
  }
  // Setext title/underline / ATX / callout / footnote / link-ref before textStart
  // gate (BH-061–065, 071, 074, 083).
  if (unwrapLeadingMarkers(target)) {
    return true;
  }
  const line = state.doc.lineAt(range.head);
  if (range.head !== line.from + textStart(line.text)) {
    return false;
  }
  const { quotes, marker, task } = lineMarkup(line.text);
  // Nested non-quote: outdent (BH-052).
  if (listItem.test(line.text) && width(state, line.text) > 0) {
    return outdentTab(target);
  }
  // Nested under blockquote: outdent spaces after `>` (BH-055).
  if (marker !== "" || task !== "") {
    if (quotes.includes(">") && quoteListNestIndent(state, quotes) > 0) {
      return outdentQuoteList(target);
    }
    // Top-level list (BH-053) or quote-prefixed list (BH-054): unwrap marker.
    if (listItem.test(line.text) || quotes.includes(">")) {
      return unwrapListMarker(target);
    }
    return false;
  }
  if (refuseQuotedSetextUnwrap(state, quotes)) {
    return true; // BH-068
  }
  // Plain blockquote text (no list marker): unwrap one `>` (BH-056).
  if (quotes.includes(">")) {
    return unwrapQuote(target);
  }
  return false;
}

/**
 * Outdent a list item nested under a blockquote by one indent unit of the
 * spaces after `>`, keeping one separator space and the marker (BH-055).
 */
function outdentQuoteList(target: Target): boolean {
  const { state } = target;
  const line = state.doc.lineAt(state.selection.main.head);
  const { quotes, marker, task } = lineMarkup(line.text);
  const gt = quotes.lastIndexOf(">");
  if (gt < 0) {
    return false;
  }
  const prefix = quotes.slice(0, gt + 1);
  const nest = quoteListNestIndent(state, quotes);
  if (nest === 0) {
    return false;
  }
  const unit = getIndentUnit(state);
  const nextNest = Math.max(0, nest - unit);
  // Keep one space after `>` as the marker separator.
  const newQuotes = prefix + indentString(state, nextNest + 1);
  const rest = line.text.slice(quotes.length);
  const textStartPos = newQuotes.length + marker.length + task.length;
  target.dispatch(
    state.update({
      changes: { from: line.from, to: line.to, insert: newQuotes + rest },
      selection: { anchor: line.from + textStartPos },
      scrollIntoView: true,
      userEvent: "delete.dedent",
    }),
  );
  return true;
}

/** Tab / Shift+Tab indent action (BH-040). Pure so unit tests need no DOM. */
export function indentationTabKey(event: {
  key: string;
  shiftKey: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
}): "indent" | "outdent" | undefined {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) {
    return undefined;
  }
  if (event.key !== "Tab") {
    return undefined;
  }
  return event.shiftKey ? "outdent" : "indent";
}

type BracketKeyEvent = {
  key: string;
  code?: string;
  keyCode?: number;
  shiftKey: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
};

/** Electron/Chromium Ctrl+[ → Escape while code stays BracketLeft (no Mod). */
function remappedCtrlBracketLeft(event: BracketKeyEvent): boolean {
  const code = event.code ?? "";
  return (
    code === "BracketLeft" && (event.key === "Escape" || event.keyCode === 27)
  );
}

function bracketIndentAction(
  event: BracketKeyEvent,
): "indent" | "outdent" | undefined {
  const code = event.code ?? "";
  // Prefer physical `code`; keyCode 219/221 covers older Electron; key text
  // still helps when code is missing. Mod+Escape is iPad/Chromium C-Esc.
  if (code === "BracketRight" || event.key === "]" || event.keyCode === 221) {
    return "indent";
  }
  if (
    code === "BracketLeft" ||
    event.key === "[" ||
    event.keyCode === 219 ||
    event.key === "Escape" ||
    event.keyCode === 27
  ) {
    return "outdent";
  }
  return undefined;
}

/**
 * Ctrl/Cmd+[ → outdent; Ctrl/Cmd+] → indent (BH-047).
 * Physical keyCodes 219/221 cover non-Latin layouts like find-keys.
 * Pure so unit tests need no DOM.
 */
export function indentationBracketKey(
  event: BracketKeyEvent,
  isMac: boolean,
): "indent" | "outdent" | undefined {
  if (event.isComposing || event.altKey || event.shiftKey) {
    return undefined;
  }
  // Bare Esc has code="Escape" — only the remap signature outdents without Mod.
  if (remappedCtrlBracketLeft(event)) {
    return "outdent";
  }
  const modifier = isMac
    ? Boolean(event.metaKey) && !event.ctrlKey
    : Boolean(event.ctrlKey) && !event.metaKey;
  if (!modifier) {
    return undefined;
  }
  return bracketIndentAction(event);
}
