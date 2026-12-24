import type { EditorState, Transaction } from "@codemirror/state";
import { continueList } from "./commands";
import { nextLinePrefix } from "./item-enter";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/**
 * Vim's `o` and `O` run this at the end of a line: Enter, except that the
 * line stays as it is. Where Enter would leave a list or quote, or unwrap an
 * empty marker, the new line continues the markup instead.
 */
export function continueBelow(target: Target): boolean {
  const { state } = target;
  const caret = state.selection.main.head;
  const enter: Transaction[] = [];
  if (!continueList({ state, dispatch: (tr) => enter.push(tr) })) {
    return false;
  }
  let keepsLine = true;
  enter[0]!.changes.iterChangedRanges((from) => {
    keepsLine &&= from >= caret;
  });
  if (keepsLine) {
    target.dispatch(enter[0]!);
    return true;
  }
  const line = state.doc.lineAt(caret);
  target.dispatch(
    state.update(
      state.replaceSelection(state.lineBreak + nextLinePrefix(line.text)),
      { scrollIntoView: true, userEvent: "input" },
    ),
  );
  return true;
}
