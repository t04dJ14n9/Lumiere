import { syntaxTree } from "@codemirror/language";
import {
  ChangeSet,
  EditorSelection,
  EditorState,
  Transaction,
  type ChangeSpec,
  type Extension,
  type Line,
  type TransactionSpec,
} from "@codemirror/state";
import { matchesEditableTable } from "./renderer-match";

/** A removal that would have left text on the line above a table. */
interface Refused {
  from: number;
  to: number;
}

/**
 * Obsidian shows a table only with a blank line (or a heading) above it, so,
 * as there, the reader's own typing and deleting keep one: text typed on that
 * line gets a line break after it, and Backspace or Delete leave it in place.
 * `applies` says whether the edit is one to watch at all.
 */
export function keepBlankLineAboveTables(applies: () => boolean): Extension {
  return EditorState.transactionFilter.of((transaction) =>
    isReaderEdit(transaction) && applies()
      ? separate(transaction)
      : transaction,
  );
}

function isReaderEdit(transaction: Transaction): boolean {
  return (
    transaction.docChanged &&
    (transaction.isUserEvent("input") || transaction.isUserEvent("delete")) &&
    !transaction.isUserEvent("input.type.compose")
  );
}

function separate(
  transaction: Transaction,
): TransactionSpec | readonly TransactionSpec[] {
  const before = transaction.startState;
  const breaks: ChangeSpec[] = [];
  const kept: ChangeSpec[] = [];
  const refused: Refused[] = [];
  transaction.changes.iterChanges((from, to, ...rest) => {
    const inserted = rest[2];
    const touching = touchedTable(transaction, to);
    const removesSpace = !inserted.length && !before.sliceDoc(from, to).trim();
    if (touching !== undefined && removesSpace) {
      refused.push({ from, to });
      return;
    }
    kept.push({ from, to, insert: inserted });
    if (touching !== undefined) {
      breaks.push({ from: touching, insert: "\n" });
    }
  });
  if (refused.length) {
    return withoutRefused(transaction, kept, refused);
  }
  return breaks.length
    ? [transaction, { changes: breaks, sequential: true }]
    : transaction;
}

/**
 * Where the table below a change ending at `to` now starts, when a blank line
 * was above it and text is now.
 */
function touchedTable(
  { startState, newDoc, changes }: Transaction,
  to: number,
): number | undefined {
  const { doc } = startState;
  const line = doc.lineAt(to);
  let table: Line | undefined = line;
  if (to !== line.from || !startsTable(startState, line)) {
    table = line.number < doc.lines ? doc.line(line.number + 1) : undefined;
    if (!table || !startsTable(startState, table)) {
      return undefined;
    }
  }
  if (table.number === 1 || doc.line(table.number - 1).text.trim()) {
    return undefined;
  }
  const start = changes.mapPos(table.from, 1);
  const moved = newDoc.lineAt(start);
  const touches =
    moved.from === start &&
    moved.number > 1 &&
    newDoc.line(moved.number - 1).text.trim() !== "";
  return touches ? start : undefined;
}

function startsTable(state: EditorState, line: Line): boolean {
  const indent = line.text.length - line.text.trimStart().length;
  for (
    let node = syntaxTree(state).resolveInner(line.from + indent, 1);
    node.parent;
    node = node.parent
  ) {
    if (node.name === "Table") {
      return node.from >= line.from && !!matchesEditableTable(node, state);
    }
  }
  return false;
}

/** The transaction without the refused removals; Backspace still moves up. */
function withoutRefused(
  transaction: Transaction,
  kept: ChangeSpec[],
  refused: readonly Refused[],
): TransactionSpec {
  const { startState } = transaction;
  const changes = ChangeSet.of(kept, startState.doc.length);
  const backward = transaction.isUserEvent("delete.backward");
  const carets = startState.selection.ranges.map((range) => {
    const removal = backward && refused.find(({ to }) => to === range.head);
    return EditorSelection.cursor(
      changes.mapPos(removal ? removal.from : range.head),
    );
  });
  return {
    changes,
    selection: EditorSelection.create(carets, startState.selection.mainIndex),
    annotations: Transaction.userEvent.of(
      transaction.annotation(Transaction.userEvent)!,
    ),
    scrollIntoView: true,
  };
}
