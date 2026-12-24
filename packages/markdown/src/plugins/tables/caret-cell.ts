import type { EditorState } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { markedFindMatch, findAllMatches } from "../../shared/note-find";
import { findMatchTouches, markdownTree } from "../livePreview/api";
import { typesText } from "../../webview/ui/typed-key";
import { focusIsUnclaimed } from "./focus-lifetime";
import { activeTables } from "./state";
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
    markedFindMatch(startState) === markedFindMatch(state) &&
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
const openCellAfterFind = EditorView.updateListener.of((update) => {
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

/**
 * The note can have the keyboard with its caret in a table that is drawn, as
 * when it opens where it was left. Typed text would go below the table, so
 * the key opens the caret's cell and types there.
 */
export function openCellToType(event: KeyboardEvent, view: EditorView): false {
  const { empty, head } = view.state.selection.main;
  if (typesText(event) && empty && event.target === view.contentDOM) {
    const table = tableAround(view.state, head);
    // At either end the caret is beside the table (`note-edges.ts`).
    if (table && table.from < head && head < table.to) {
      enterTableAtSourcePosition(view, head);
    }
  }
  return false;
}

/**
 * Drawing a block again beside the table (the Before of a Git change) can draw
 * the table anew as well: its open cell left the page with the old one, and
 * goes on in the new one. A table that only scrolled away has no new one.
 */
export const reopenRedrawnCell = EditorView.updateListener.of(({ view }) => {
  const table = activeTables.get(view);
  const isLost = () =>
    table?.editor?.dom.isConnected === false &&
    activeTables.get(view) === table &&
    focusIsUnclaimed(view.dom.ownerDocument, view.dom);
  if (!isLost()) {
    return;
  }
  queueMicrotask(() => {
    const { head } = view.state.selection.main;
    if (isLost() && enterTableAtSourcePosition(view, head)) {
      table?.suspend(true);
    }
  });
});

/** Opens the cell of a caret that would otherwise be hidden in its table. */
export const caretCell = [
  openCellAfterFind,
  reopenRedrawnCell,
  EditorView.domEventHandlers({ keydown: openCellToType }),
];
