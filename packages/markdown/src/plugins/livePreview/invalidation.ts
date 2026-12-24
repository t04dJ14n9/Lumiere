import type { Transaction } from "@codemirror/state";
import {
  revealedSelection,
  revealMovedWithoutSelection,
} from "../../webview/ui/pointer-selection";
import {
  placeCaret,
  setEditorFocus,
  unplaceCaret,
} from "../../webview/ui/editor-focus";
import { decorationOnlyEffects } from "../../webview/ui/decoration-only-effects";
import { treeReached } from "./api";
import { blockRenderers } from "./registry";
import { changedRegion } from "./changed-region";

export { changedRegion, type Region } from "./changed-region";

/**
 * Which lines of the new document a transaction may have re-rendered, and
 * why. `text`: the source changed there, so its blocks are indexed again.
 * `selection`: the caret entered or left there, so blocks may reveal or
 * hide their source. `metadata`: something outside the text changed (a
 * renderer, an effect such as a resource refresh), so every line counts.
 */
export interface RenderInvalidation {
  fromLine: number;
  toLine: number;
  reason: "text" | "metadata" | "selection";
}

/**
 * Whether a parse reached further than the tree the last transaction held,
 * without an edit (CodeMirror's background parse, Live Preview's, a replaced
 * tree). The block index is found again whole for it, so blocks that were
 * not indexed before need decorations whatever else the transaction carries.
 */
export function parseAdvancedWithoutEdit(tr: Transaction): boolean {
  return !tr.docChanged && treeReached(tr) !== undefined;
}

/**
 * Whether a transaction changes anything besides the text, the selection,
 * the editor's focus and the caret's placement (which, like the selection,
 * matter only where the selection is). An effect counts unless its plugin
 * registered it as decoration-only (`decorationOnlyEffects`): an unknown one
 * may ask for a redraw, so it redraws every block. A parse that advanced
 * counts too: a decoration-only effect can be the first to see it, since the
 * tree is read from the state, not from an effect.
 */
export function changesMetadata(tr: Transaction): boolean {
  const isDecorationOnly = tr.state.facet(decorationOnlyEffects);
  return (
    tr.effects.some(
      (effect) =>
        !effect.is(setEditorFocus) &&
        !effect.is(placeCaret) &&
        !effect.is(unplaceCaret) &&
        !isDecorationOnly(effect),
    ) ||
    tr.reconfigured ||
    tr.startState.facet(blockRenderers) !== tr.state.facet(blockRenderers) ||
    parseAdvancedWithoutEdit(tr)
  );
}

/** The invalidations of one transaction, in new-document lines. */
export function renderInvalidations(tr: Transaction): RenderInvalidation[] {
  const doc = tr.state.doc;
  if (changesMetadata(tr)) {
    return [{ fromLine: 1, toLine: doc.lines, reason: "metadata" }];
  }
  const result: RenderInvalidation[] = [];
  const region = changedRegion(tr);
  if (region) {
    result.push({
      fromLine: doc.lineAt(region.from).number,
      toLine: doc.lineAt(region.to).number,
      reason: "text",
    });
  }
  if (
    tr.selection ||
    tr.docChanged ||
    revealMovedWithoutSelection(tr.startState, tr.state)
  ) {
    // Not the find bar's matches: other ones come with an effect, which
    // counts every line above, and an edit only moves them with their text.
    // After Find all there can be thousands.
    const before = revealedSelection(tr.startState).map((range) =>
      range.map(tr.changes),
    );
    for (const range of [...before, ...revealedSelection(tr.state)]) {
      result.push({
        fromLine: doc.lineAt(range.from).number,
        toLine: doc.lineAt(range.to).number,
        reason: "selection",
      });
    }
  }
  return result;
}
