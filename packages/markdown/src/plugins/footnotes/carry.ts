import { StateField, type Transaction } from "@codemirror/state";
import {
  carryFootnotes,
  knownFootnotes,
  updateFootnoteBlocks,
  type Footnotes,
} from "../../markdown/metadata/footnote-extract";
import { lowerBound } from "../../shared/positions";
import { definitionOnLine } from "../../markdown/metadata/footnote-definitions";
import {
  changedBlocks,
  documentTree,
  editTouches,
  isPlainTextEdit,
} from "../livePreview/api";

/**
 * Moves the footnotes Live Preview already numbered to the next document
 * version when an edit cannot have changed them (a word typed outside every
 * footnote, an Enter in prose), so typing in a long note does not extract
 * them all again.
 */
export const footnoteCarry = StateField.define<null>({
  create: () => null,
  update(value, transaction) {
    const known = knownFootnotes(transaction.startState.doc);
    if (
      known &&
      (untouchedFootnotes(transaction, known) ||
        untouchedByBlockEdit(transaction, known))
    ) {
      carryFootnotes(transaction.startState.doc, transaction.newDoc, (at) =>
        transaction.changes.mapPos(at),
      );
    } else if (known) {
      const region = changedBlocks(transaction);
      const tree = transaction.state.field(documentTree, false);
      if (
        tree &&
        tree.length === transaction.newDoc.length &&
        region &&
        transaction.startState.field(documentTree).length ===
          transaction.startState.doc.length
      ) {
        updateFootnoteBlocks({
          before: transaction.startState.doc,
          after: transaction.newDoc,
          changes: transaction.changes,
          tree,
          region,
        });
      }
    }
    return value;
  },
});

function untouchedFootnotes(
  transaction: Transaction,
  known: Footnotes,
): boolean {
  if (!isPlainTextEdit(transaction)) {
    return false;
  }
  const before = transaction.startState.doc;
  const after = transaction.newDoc;
  let marks = false;
  transaction.changes.iterChanges((...change) => {
    const [fromA, toA, , , inserted] = change;
    // On a line with footnote syntax, any word can make or unmake one: a
    // space in `[^label]` ends the reference, and `^[` before it becomes an
    // inline footnote. (A plain edit keeps line numbers.)
    const line = before.lineAt(fromA);
    marks ||=
      /[[\]^]/.test(before.sliceString(fromA, toA) + inserted.toString()) ||
      /\[\^|\^\[/.test(line.text + "\n" + after.line(line.number).text);
  });
  if (marks) {
    return false;
  }
  for (const note of known.definitions) {
    if (editTouches(transaction, note.from, note.to)) {
      return false;
    }
  }
  for (const [at, note] of known.references) {
    const end = note.label ? at + note.label.length + 3 : note.to;
    if (editTouches(transaction, at, end)) {
      return false;
    }
  }
  return true;
}

const SYNTAX = /\[\^|\^\[/;

/**
 * Whether an edit that is not a plain word (an Enter, a list mark, an
 * indent) left the footnotes as they were, the blocks it changed
 * (`changedBlocks`) being the only place it could have touched them.
 * Outside those blocks the references are the same syntax nodes and the
 * definition lines the same lines. What the blocks held before and holds
 * now has no `[^` or `^[`, so nothing there made or lost a reference or a
 * definition. A definition just above them could still reach into them with
 * a continuation line (and past them, over the definitions below), so the
 * last one above is read again and must end where it did, above the blocks.
 * A tree that covers the whole note on both sides is needed: the blocks come
 * from it.
 */
function untouchedByBlockEdit(
  transaction: Transaction,
  known: Footnotes,
): boolean {
  const before = transaction.startState.doc;
  const after = transaction.newDoc;
  const region = changedBlocks(transaction);
  if (
    !region ||
    transaction.startState.field(documentTree).length < before.length ||
    transaction.state.field(documentTree).length < after.length
  ) {
    return false;
  }
  // The same span of the document before the edit (all changes are in it).
  const was = transaction.changes.invertedDesc;
  const oldFrom = was.mapPos(region.from, -1);
  const oldTo = was.mapPos(region.to, 1);
  if (
    SYNTAX.test(before.sliceString(oldFrom, oldTo)) ||
    SYNTAX.test(after.sliceString(region.from, region.to))
  ) {
    return false;
  }
  const above =
    known.definitions[
      lowerBound(
        known.definitions.map((note) => note.from),
        region.from,
      ) - 1
    ];
  if (!above) {
    return true;
  }
  const reread = definitionOnLine(after, after.lineAt(above.from).number);
  return above.to < region.from && reread?.to === above.to;
}
