import {
  EditorState,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import {
  orderedItem,
  renumberRuns,
  runSiblings,
  type OrderedItem,
} from "../../markdown/ordered-lists";
import { inLiteralBlock } from "../../markdown/literal-blocks";

/** Edits this large are left alone: numbering is for typing, not imports. */
const MAX_LINES = 200;

/**
 * As in Obsidian, an edit inside an ordered list numbers the list again
 * (`1. 1. 1.` becomes `1. 2. 3.`), in the same undo step. Opening a note, or
 * editing elsewhere, leaves its numbers as they are.
 */
export const renumberOnEdit = EditorState.transactionFilter.of((tr) => {
  if (
    !tr.docChanged ||
    !(
      tr.isUserEvent("input") ||
      tr.isUserEvent("delete") ||
      tr.isUserEvent("move")
    )
  ) {
    return tr;
  }
  const changes = renumberRuns(
    tr.newDoc,
    changedLines(tr),
    tr.startState.tabSize,
    {
      kept: keptStarts(tr),
      // `tr.state` is read only when a line looks like an item.
      literal: (pos) => inLiteralBlock(tr.state, pos),
    },
  );
  return changes.length
    ? [tr, { changes, sequential: true } satisfies TransactionSpec]
    : tr;
});

/**
 * A list keeps counting from where it started when an edit deletes items,
 * strips their numbers or moves them out a level, as in Obsidian (measured in
 * 1.14.4: deleting `1. a` from `1. 2. 3.` leaves `1. b`, from `3. 4. 5.`
 * leaves `3. b`). The first item left after each such one gets that number,
 * used if it is now the first of a list: by its new line.
 */
function keptStarts(tr: Transaction): Map<number, number> {
  const old = tr.startState.doc;
  const { tabSize } = tr.startState;
  const literal = (pos: number) => inLiteralBlock(tr.startState, pos);
  const reading = { tabSize, literal };
  // What the list of each item already passed started at, by old line, so
  // that a long list is read once however many of its items the edit takes.
  const starts = new Map<number, number>();
  const kept = new Map<number, number>();
  tr.changes.iterChangedRanges((fromA, toA) => {
    const item = orderedItem(old, old.lineAt(fromA).number, tabSize);
    // A passed item was dealt with by the search that passed it.
    if (!item || starts.has(item.line)) {
      return;
    }
    const isDeleted = fromA <= item.from && toA > item.to;
    // Checked before the list is read: an edit can change thousands of
    // numbers, or move hundreds of items.
    if ((!isDeleted && staysListed(tr, item)) || literal(item.from)) {
      return;
    }
    let start = item.number;
    for (const above of runSiblings(old, item, -1, reading)) {
      const known = starts.get(above.line);
      if (known !== undefined) {
        start = known;
        break;
      }
      start = above.number;
    }
    for (const next of runSiblings(old, item, 1, reading)) {
      starts.set(next.line, start);
      const { from } = old.line(next.line);
      // Another caret of the same edit may have taken the next items too.
      if (from >= toA && staysListed(tr, next)) {
        const at = tr.changes.mapPos(from);
        kept.set(tr.newDoc.lineAt(at).number, start);
        return;
      }
    }
  });
  return kept;
}

/**
 * Whether the edit leaves `item` numbered and not moved out a level. One moved
 * in hands nothing on: Tab numbers the list it leaves itself.
 */
function staysListed(tr: Transaction, item: OrderedItem): boolean {
  const line = tr.newDoc.lineAt(tr.changes.mapPos(item.from, 1)).number;
  const now = orderedItem(tr.newDoc, line, tr.startState.tabSize);
  return now !== undefined && now.depth >= item.depth;
}

/** The lines an edit touched, and the lines next to them, in the new note. */
function changedLines(tr: Transaction): Set<number> {
  const lines = new Set<number>();
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const first = tr.newDoc.lineAt(fromB).number;
    const last = tr.newDoc.lineAt(toB).number;
    for (let n = first - 1; n <= Math.min(last + 1, first + MAX_LINES); n++) {
      lines.add(n);
    }
  });
  return lines;
}
