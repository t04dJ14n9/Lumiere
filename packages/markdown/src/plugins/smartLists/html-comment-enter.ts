import { EditorSelection } from "@codemirror/state";
import type { EditorState, Transaction } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import {
  continuationPrefix,
  softBreakPrefix,
} from "../../markdown/list-markup";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/**
 * Enter / Shift+Enter inside an HTML comment must not split the comment
 * (`<!--|x-->` → `<!--\n|x-->` breaks CommentBlock / Comment). Exit after
 * the comment node instead (BH-097 / ATX exit BH-084 parity).
 *
 * Claims only when the caret is strictly inside the node (not at either
 * edge), so a break before/after the comment still works. A comment that
 * already spans lines takes a break anywhere but inside its markers.
 */
export function exitHtmlComment(target: Target, soft: boolean): boolean {
  const { state } = target;
  const range = state.selection.main;
  if (state.selection.ranges.length > 1 || !range.empty) {
    return false;
  }
  const caret = range.head;
  const tree = syntaxTree(state);
  let node: SyntaxNode | null = tree.resolveInner(caret, -1);
  while (node) {
    if (node.name === "CommentBlock" || node.name === "Comment") {
      if (
        caret > node.from &&
        caret < node.to &&
        breaksComment(state, node, caret)
      ) {
        const line = state.doc.lineAt(caret);
        const below = soft ? continuationPrefix(line.text) : "";
        // Prefer quote/list prefix from the comment's own line when the
        // comment sits under markup (`> <!--|x-->`).
        const insert = state.lineBreak + below;
        target.dispatch(
          state.update({
            changes: { from: node.to, insert },
            selection: EditorSelection.cursor(node.to + insert.length),
            scrollIntoView: true,
            userEvent: "input",
          }),
        );
        return true;
      }
      return false;
    }
    node = node.parent;
  }
  return false;
}

function breaksComment(
  state: EditorState,
  node: SyntaxNode,
  caret: number,
): boolean {
  const { doc } = state;
  if (doc.lineAt(node.from).number === doc.lineAt(node.to).number) {
    return true;
  }
  const closer = node.from + state.sliceDoc(node.from, node.to).indexOf("-->");
  return caret < node.from + 4 || (caret > closer && caret < closer + 3);
}

/**
 * Enter inside an inline comment that spans lines (`exitHtmlComment` has
 * passed it on) adds a plain line. Continuing the list it sits in would write
 * a marker into the comment.
 */
export function breakInlineComment(target: Target): boolean {
  const { state } = target;
  const caret = state.selection.main.head;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(caret, -1);
  while (node && node.name !== "Comment") {
    node = node.parent;
  }
  if (!node || caret >= node.to) {
    return false;
  }
  const line = state.doc.lineAt(caret);
  target.dispatch(
    state.update(
      state.replaceSelection(state.lineBreak + softBreakPrefix(line.text)),
      { scrollIntoView: true, userEvent: "input" },
    ),
  );
  return true;
}
