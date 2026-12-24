import {
  EditorSelection,
  EditorState,
  Prec,
  type Extension,
  type Text,
  type Transaction,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { closingFenceOnLine } from "../../markdown/properties/header-parts";
import { restoredSelection } from "../../webview/ui/editor-focus";
import { typesText } from "../../webview/ui/typed-key";

const bodyStarts = new WeakMap<Text, number | undefined>();

/**
 * Where the note's body begins: the offset after the closing `---` line of a
 * closed frontmatter block, or undefined without one. It mirrors the Markdown
 * dialect's Frontmatter rule (an unclosed block is not a properties block),
 * with the same closing line (`CLOSING_FENCE`): a line the dialect does not
 * close the block with must not hold the caret out of visible Markdown.
 */
export function frontmatterBodyStart(doc: Text): number | undefined {
  if (!bodyStarts.has(doc)) {
    bodyStarts.set(doc, findBodyStart(doc));
  }
  return bodyStarts.get(doc);
}

function findBodyStart(doc: Text): number | undefined {
  if (doc.lines < 2 || !/^\uFEFF?---\r?$/.test(doc.line(1).text)) {
    return undefined;
  }
  for (let number = 2; number <= doc.lines; number++) {
    const line = doc.line(number);
    const fence = closingFenceOnLine(line.text);
    if (fence) {
      const end = line.from + fence.index + fence[0].length;
      return end < line.to ? end : Math.min(doc.length, line.to + 1);
    }
  }
  return undefined;
}

/**
 * Whether `transaction` leaves the note's closed header exactly as it was. It
 * then ends at the same offset in the new document, which is recorded, so
 * nothing below the header (the body, however long) is read again. An edit at
 * the header's exact end counts as touching it: it can extend a fence at the
 * end of the note or form a CRLF. False without a closed header, since any
 * edit may close one.
 */
export function keepsHeader(transaction: Transaction): boolean {
  const before = frontmatterBodyStart(transaction.startState.doc);
  if (before === undefined || transaction.changes.touchesRange(0, before)) {
    return false;
  }
  bodyStarts.set(transaction.newDoc, before);
  return true;
}

const typed = (transaction: Transaction) =>
  // Find's Replace is a command, not typing: it replaces in the header too.
  (transaction.isUserEvent("input") &&
    !transaction.isUserEvent("input.replace")) ||
  transaction.isUserEvent("delete") ||
  transaction.isUserEvent("move");

/**
 * Obsidian 1.14.4 never lets the text caret into the Properties block
 * (docs/obsidian-measurements/properties/caret-and-properties.mjs): every
 * selection endpoint that lands in the frontmatter (arrow keys, Home,
 * Ctrl+Home, Select All, Shift+arrows, programmatic reveals, undo) is moved to
 * the start of the body, and typing or deleting (Backspace at the start of the
 * body) never reaches into it. Edits made through the Properties controls are
 * not user input events, so they pass.
 */
export function propertyCaretGuard(active: () => boolean): Extension {
  return EditorState.transactionFilter.of((transaction) => {
    if (!active()) {
      return transaction;
    }
    const before = frontmatterBodyStart(transaction.startState.doc);
    if (
      before !== undefined &&
      transaction.docChanged &&
      !keepsHeader(transaction) &&
      typed(transaction) &&
      transaction.changes.touchesRange(0, before - 1)
    ) {
      return [];
    }
    const start = frontmatterBodyStart(transaction.newDoc);
    if (start === undefined) {
      return transaction;
    }
    const resulting = transaction.newSelection;
    if (resulting.ranges.every((range) => range.from >= start)) {
      return transaction;
    }
    const clamp = (position: number) => Math.max(position, start);
    return [
      transaction,
      {
        selection: EditorSelection.create(
          resulting.ranges.map((range) =>
            EditorSelection.range(clamp(range.anchor), clamp(range.head)),
          ),
          resulting.mainIndex,
        ),
        // The positions are the new document's, after the changes.
        sequential: true,
      },
    ];
  });
}

/**
 * A note opens with the caret at 0, inside the header: selecting it again has
 * the guard move it below. Nobody placed it there, so it reveals nothing.
 */
export function keepCaretBelowHeader(view: EditorView): void {
  view.dispatch({
    selection: view.state.selection,
    annotations: restoredSelection.of(true),
  });
}

/** Whether the note ends with its header's closing `---`, with no line after. */
function endsWithHeader(doc: Text): boolean {
  const hasOpenLine = doc.line(doc.lines).length === 0;
  return !hasOpenLine && frontmatterBodyStart(doc) === doc.length;
}

/**
 * Text that a paste, a command or typing puts after the closing `---` of such
 * a note goes on a line of its own: on the `---` it would break the header.
 */
export function textBelowHeader(active: () => boolean): Extension {
  return EditorState.transactionFilter.of((transaction) => {
    const { doc } = transaction.startState;
    if (
      !transaction.isUserEvent("input") ||
      !endsWithHeader(doc) ||
      !active()
    ) {
      return transaction;
    }
    let isOnFence = false;
    transaction.changes.iterChanges((from, ...[, , , inserted]) => {
      isOnFence ||= from === doc.length && inserted.line(1).length > 0;
    });
    return isOnFence
      ? [{ changes: { from: doc.length, insert: "\n" } }, transaction]
      : transaction;
  });
}

/**
 * Such a note has no line on the page either, and the browser types nowhere
 * without one, so the first key adds it.
 */
export function startBodyLine(event: KeyboardEvent, view: EditorView): void {
  const { doc, readOnly } = view.state;
  if (
    event.target === view.contentDOM &&
    typesText(event) &&
    !readOnly &&
    endsWithHeader(doc)
  ) {
    view.dispatch({
      changes: { from: doc.length, insert: "\n" },
      selection: { anchor: doc.length + 1 },
      userEvent: "input",
    });
  }
}

/** What keeps the caret and typed text out of the header while its sheet shows. */
export function headerGuards(active: () => boolean): Extension {
  return [
    propertyCaretGuard(active),
    textBelowHeader(active),
    // After Vim, whose normal mode takes the key.
    Prec.lowest(
      EditorView.domEventHandlers({
        keydown(event, view) {
          if (active()) {
            startBodyLine(event, view);
          }
          return false;
        },
      }),
    ),
  ];
}
