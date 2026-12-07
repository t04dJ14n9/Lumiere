import type {
  ChangeDesc,
  EditorState,
  Range,
  Transaction,
} from "@codemirror/state";
import type { Decoration } from "@codemirror/view";
import type { SyntaxNode, Tree } from "@lezer/common";
import { documentTree } from "./document-tree";
import { changedBlocks } from "./changed-region";
import { renderRevision } from "./blocks";
import { cachedRevealRanges, inlineRenderers } from "./registry";
import { unresolvedLinks } from "../links/api";

/**
 * What the persistent inline renderers (tall embeds) drew off screen, per
 * node, and what it was drawn from. A caret move rebuilt every one of them
 * though only those near the caret can change.
 */
export interface OffscreenDrawing {
  state: EditorState;
  drawn: Map<string, readonly Range<Decoration>[]>;
}

/**
 * The previous drawing, and the spans where it may no longer hold. After an
 * edit, `before` takes a position of the new document back to the previous
 * one, where the drawing was made, and the spans are the new document's.
 */
export interface OffscreenReuse {
  previous: OffscreenDrawing;
  dirty: readonly { from: number; to: number }[];
  before?: ChangeDesc;
}

/**
 * Whether transactions may change what an off-screen widget draws: any edit,
 * effect or reconfiguration may. A drawing made before one is forgotten,
 * even when the inline decorations skip that update (while composing).
 */
export function outdatesOffscreenDrawing(
  transactions: readonly Transaction[],
): boolean {
  return transactions.some(
    (tr) => tr.docChanged || tr.effects.length > 0 || tr.reconfigured,
  );
}

/**
 * The transaction among `transactions` whose edit the drawing can be carried
 * through: a lone edit that only changed text (a typed word, an Enter), with
 * no effect or reconfiguration to say anything else changed. Other
 * transactions outdate the drawing (`outdatesOffscreenDrawing`).
 */
export function typingEdit(
  transactions: readonly Transaction[],
): Transaction | undefined {
  const [only] = transactions;
  return transactions.length === 1 &&
    only!.docChanged &&
    only!.effects.length === 0 &&
    !only!.reconfigured
    ? only
    : undefined;
}

/**
 * Whether `previous`, made since the last such transaction, can stand for
 * off-screen widgets in `state`, apart from those in the returned dirty
 * spans: it can unless the tree, renderer list, render revision or set of
 * unresolved links changed. With `edit`, the transaction from the state
 * `previous` was drawn for to `state`, a changed tree is expected: the
 * blocks the edit changed (`changedBlocks`) are dirty too, and a widget
 * elsewhere is the same one, moved by the edit.
 */
export function offscreenReuse(
  previous: OffscreenDrawing | undefined,
  state: EditorState,
  edit?: Transaction,
): OffscreenReuse | undefined {
  if (!previous) {
    return undefined;
  }
  const before = previous.state;
  const changed = edit && changedBlocks(edit);
  if (edit && (before !== edit.startState || !changed)) {
    return undefined;
  }
  if (
    (!edit && before.field(documentTree) !== state.field(documentTree)) ||
    before.facet(inlineRenderers) !== state.facet(inlineRenderers) ||
    before.field(renderRevision, false) !==
      state.field(renderRevision, false) ||
    before.field(unresolvedLinks, false) !== state.field(unresolvedLinks, false)
  ) {
    return undefined;
  }
  if (!edit) {
    return {
      previous,
      dirty: [...revealScopes(before), ...revealScopes(state)],
    };
  }
  const { changes } = edit;
  const moved = revealScopes(before).map((span) => ({
    from: changes.mapPos(span.from, -1),
    to: changes.mapPos(span.to, 1),
  }));
  return {
    previous,
    dirty: [...moved, ...revealScopes(state), changed!],
    before: changes.invertedDesc,
  };
}

const SCOPE = /^(Paragraph|Task|ATXHeading[1-6]|SetextHeading[1-6]|TableCell)$/;

/**
 * The text whose reveal can depend on the selection: each reveal range,
 * widened to the paragraphs, headings or table cells around its ends,
 * since a reveal reaches along a chain of inline elements within one.
 */
function revealScopes(state: EditorState): { from: number; to: number }[] {
  const tree = state.field(documentTree);
  return cachedRevealRanges(state).map((range) => {
    const ends = [range.from, range.to].flatMap((at) => [
      scopeAround(tree, at, -1),
      scopeAround(tree, at, 1),
    ]);
    return {
      from: Math.min(range.from, ...ends.map((node) => node?.from ?? Infinity)),
      to: Math.max(range.to, ...ends.map((node) => node?.to ?? -Infinity)),
    };
  });
}

function scopeAround(
  tree: Tree,
  position: number,
  side: -1 | 1,
): SyntaxNode | null {
  for (
    let node: SyntaxNode | null = tree.resolveInner(position, side);
    node;
    node = node.parent
  ) {
    if (SCOPE.test(node.name)) {
      return node;
    }
  }
  return null;
}
