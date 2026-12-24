import type { EditorState, Transaction } from "@codemirror/state";
import { indentLines, isListItem } from "./indent-lines";
import { quoteMarks } from "../../markdown/list-markup";
import { nestQuote, onPlainQuote, unnestQuotes } from "./quote-indent";
import { onFootnoteDefinitionLine } from "./footnote-indent";
import { onQuotedSetextHeading } from "./setext-quote-indent";
import { onLinkReferenceDefinitionLine } from "./linkref-indent";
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

/** Tab: HR/fence/math-fence no-op (BH-088/089/090), footnote-def no-op (BH-067), link-ref no-op (BH-069), quoted-setext no-op (BH-068), quoted-ATX no-op (BH-070), nest quote (BH-058), setext no-op (BH-066), plain ATX no-op (BH-087), else indent lines and list items. */
export function indentTab(target: Target): boolean {
  // Read-only: the key is used up, and nothing changes.
  if (target.state.readOnly) {
    return true;
  }
  if (caretOnLiteralLine(target.state)) {
    return indentLines(target, 1);
  }
  return indentMarkdownLine(target);
}

function indentMarkdownLine(target: Target): boolean {
  const state = guardState(target.state);
  // `- - -` / `* * *` look like list items but are thematic breaks;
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
  return indentLines(target, 1);
}

/**
 * Shift+Tab, as in Obsidian: the cursor's line decides. In a quote of two
 * levels or more the selected quotes lose one; otherwise list items move out
 * and other lines lose indentation, never a lone quote marker.
 */
export function outdentTab(target: Target): boolean {
  const { state } = target;
  // Shift+Tab never moves focus out of the note, even with nothing to do.
  if (state.readOnly) {
    return true;
  }
  const line = state.doc.lineAt(state.selection.main.head);
  const isNestedQuote =
    quoteMarks(line.text).depth > 1 &&
    !isListItem(state, line) &&
    !caretOnLiteralLine(state);
  return isNestedQuote ? unnestQuotes(target) : indentLines(target, -1);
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
