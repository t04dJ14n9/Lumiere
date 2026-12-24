import type { EditorState } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { currentFindMatch, findAllMatches } from "../../shared/note-find";
import { findMatchTouches, markdownTree } from "../livePreview/api";
import { enterTableAtSourcePosition } from "./widget";

function tableAround(
  state: EditorState,
  at: number,
): { from: number; to: number } | undefined {
  const inner = markdownTree(state).resolveInner(at, -1);
  for (let node: typeof inner | null = inner; node; node = node.parent) {
    if (node.name === "Table") {
      return node;
    }
  }
  return undefined;
}

/**
 * Whether the caret is in a table that a match of the find bar held open as
 * source, and no match does any more.
 */
export function leavesCaretInTable(
  update: Pick<ViewUpdate, "startState" | "state" | "changes">,
): boolean {
  const { startState, state, changes } = update;
  if (
    currentFindMatch(startState) === currentFindMatch(state) &&
    findAllMatches(startState) === findAllMatches(state)
  ) {
    return false;
  }
  const table = tableAround(state, state.selection.main.head);
  const before = changes.invertedDesc;
  return (
    table !== undefined &&
    findMatchTouches(
      startState,
      before.mapPos(table.from),
      before.mapPos(table.to),
    ) &&
    !findMatchTouches(state, table.from, table.to)
  );
}

/**
 * Drawn again, such a table would hide the caret (Escape in the find bar
 * leaves it at the match), so the caret's cell opens.
 */
export const openCellAfterFind = EditorView.updateListener.of((update) => {
  if (!leavesCaretInTable(update)) {
    return;
  }
  const { view, state } = update;
  // Opening moves the selection, which an update may not; by then the closed
  // bar has given the note the focus.
  queueMicrotask(() => {
    const { doc, selection } = view.state;
    if (view.hasFocus && doc === state.doc && selection.eq(state.selection)) {
      enterTableAtSourcePosition(view, selection.main.head);
    }
  });
});
