import type { EditorState, Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { foldedRanges as languageFoldedRanges } from "@codemirror/language";
import { caretPlaced, placeCaret } from "../../webview/ui/editor-focus";
import { typesText } from "../../webview/ui/typed-key";
import { blockIndex } from "./blocks";
import { isSourceRevealed } from "./revealed-block";
import { revealed } from "./registry";
import { documentTree } from "./document-tree";
import { htmlElements, isBlockElement, objectSpan } from "./html-elements";
import type { RenderBlock } from "./api";

export function renderedWidgets(
  state: EditorState,
  from: number,
  to: number,
): readonly RenderBlock[] {
  const folds = foldedRanges(state);
  return (
    state
      .field(blockIndex, false)
      ?.filter(
        (block) =>
          block.from <= to &&
          block.to >= from &&
          block.renderer.editing === "widget" &&
          !folds.some((fold) => fold.from < block.to && fold.to > block.from) &&
          !block.renderer.showSource?.(state, block),
      ) ?? []
  );
}

export function revealedSourceBlocks(
  state: EditorState,
  from: number,
  to: number,
): readonly RenderBlock[] {
  // Fold filtering belongs to the caller's source-line policy: a motion head
  // outside a folded block cannot be inside its source, so it is not pulled in.
  return (
    state
      .field(blockIndex, false)
      ?.filter(
        (block) =>
          block.from <= to &&
          block.to >= from &&
          block.renderer.editing === "reveal" &&
          (Boolean(block.renderer.showSource?.(state, block)) ||
            isSourceRevealed(state, block)),
      ) ?? []
  );
}

export function foldedRanges(state: EditorState) {
  const ranges: { from: number; to: number }[] = [];
  languageFoldedRanges(state).between(0, state.doc.length, (from, to) => {
    const previous = ranges.at(-1);
    // Nested folds remain stored when an enclosing heading is collapsed.
    if (previous && from <= previous.to) {
      previous.to = Math.max(previous.to, to);
    } else {
      ranges.push({ from, to });
    }
  });
  return ranges;
}

/** Escape prefers the following line; at EOF it returns to the preceding line. */
export function escapeBlock(state: EditorState): number | undefined {
  const head = state.selection.main.head;
  const block = state
    .field(blockIndex, false)
    ?.find((item) => item.from <= head && head <= item.to);
  if (!block) {
    return undefined;
  }
  const line = state.doc.lineAt(block.to);
  if (line.to < state.doc.length) {
    return line.to + 1;
  }
  return block.from > 0 ? block.from - 1 : undefined;
}

/** Whether a block element drawn in place of its source covers `line`. */
function isUnderBlockElement(state: EditorState, line: Line): boolean {
  const tree = state.field(documentTree, false);
  let isCovered = false;
  tree?.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.name !== "HTMLTag") {
        return;
      }
      for (const each of htmlElements(
        state,
        tree,
        node.node.parent!,
      ).values()) {
        const span = objectSpan(state, each);
        isCovered ||=
          each.drawing === "object" &&
          isBlockElement(each.name) &&
          span.from <= line.from &&
          span.to >= line.to &&
          !revealed(state, span.from, span.to);
      }
    },
  });
  return isCovered;
}

/**
 * Vertical motion into a rendered block: a block that reveals its source
 * (math, code, callouts, diagrams, embeds) is entered at the start of its
 * first or last line (at the block's own start when a prefix comes before
 * it there), revealing it, as in Obsidian; a widget block (a table) is
 * skipped. An HTML block, or a block element written in a line, is entered at
 * the caret's column. A block that already holds the caret is not entered
 * again, drawn or not: the editor's own motion goes on from the caret's line.
 */
export function verticalBlock(
  state: EditorState,
  direction: -1 | 1,
): number | undefined {
  // One target would drop the other carets: the editor's motion moves them all.
  if (state.selection.ranges.length > 1 || !state.selection.main.empty) {
    return undefined;
  }
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const next = line.number + direction;
  if (next < 1 || next > state.doc.lines) {
    return undefined;
  }
  const target = state.doc.line(next);
  if (
    foldedRanges(state).some(
      (fold) => fold.from < target.to && fold.to > target.from,
    )
  ) {
    return undefined;
  }
  const block = state
    .field(blockIndex, false)
    ?.find(
      (item) =>
        item.from <= target.to &&
        item.to >= target.from &&
        (head < item.from || head > item.to) &&
        !revealed(state, item.from, item.to),
    );
  const column = state.selection.main.head - line.from;
  const sameColumn = Math.min(target.from + column, target.to);
  if (!block) {
    return isUnderBlockElement(state, target) ? sameColumn : undefined;
  }
  if (block.renderer.kind === "HTMLBlock") {
    return sameColumn;
  }
  if (block.renderer.editing === "reveal") {
    const lineStart =
      direction > 0
        ? state.doc.lineAt(block.from).from
        : state.doc.lineAt(block.to).from;
    // A block may start after a list, quote or indentation prefix on its
    // line (`- ![[a.png]]`): its line's start would not touch, so reveal, it.
    return Math.max(lineStart, block.from);
  }
  return direction > 0
    ? Math.min(state.doc.length, state.doc.lineAt(block.to).to + 1)
    : Math.max(0, state.doc.lineAt(block.from).from - 1);
}

/**
 * A caret nobody placed yet can sit inside a block that is still drawn, where
 * the editor's line motion has no rows to move between: show the source first.
 * Returns false, so the key goes on to the motion.
 */
export function revealCaretBlock(view: EditorView): false {
  const { state } = view;
  const { head } = state.selection.main;
  const isInDrawnBlock =
    state.field(caretPlaced, false) === false &&
    state
      .field(blockIndex, false)
      ?.some(
        (block) =>
          block.renderer.editing === "reveal" &&
          block.from <= head &&
          head <= block.to,
      );
  if (isInDrawnBlock) {
    view.dispatch({ effects: placeCaret.of(null) });
  }
  return false;
}

/**
 * Typed text would land beside what is drawn around a caret nobody placed yet
 * (a block, a link, a formula), on the nearest text the browser finds: show the
 * source before it arrives.
 */
export function typeAtUnplacedCaret(
  event: KeyboardEvent,
  view: EditorView,
): false {
  if (typesText(event) && view.state.field(caretPlaced, false) === false) {
    view.dispatch({ effects: placeCaret.of(null) });
  }
  return false;
}

export function moveTo(target: (state: EditorState) => number | undefined) {
  return (view: EditorView): boolean => {
    const anchor = target(view.state);
    if (anchor === undefined) {
      return false;
    }
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
    return true;
  };
}
