import { EditorSelection } from "@codemirror/state";
import type { EditorState, Transaction } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { lineMarkup } from "../../markdown/list-markup";
import {
  LITERAL_BLOCKS,
  inLiteralBlock,
  isPastComment,
} from "../../markdown/literal-blocks";
import { renumberAround } from "../../markdown/ordered-lists";

interface Target {
  state: EditorState;
  dispatch: (tr: Transaction) => void;
}

/**
 * What the next line of this one's quote or list starts with: the same
 * quotes, then the next marker and an open task box.
 */
export function nextLinePrefix(text: string): string {
  const { quotes, marker, task: box } = lineMarkup(text);
  const number = /^(\d+)([.)])/u.exec(marker);
  const next = number ? `${Number(number[1]) + 1}${number[2]} ` : marker;
  return quotes.replace(/>$/u, "> ") + next + (box ? "[ ] " : "");
}

/** Blocks in a list item that Enter continues as themselves. */
const OWN_ENTER: ReadonlySet<string> = new Set([
  ...LITERAL_BLOCKS,
  "Blockquote",
  "Table",
]);

/** The list item whose continuation line (not its marker line) holds `pos`. */
export function continuedItem(
  state: EditorState,
  pos: number,
): SyntaxNode | null {
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
    node;
    node = node.parent
  ) {
    if (OWN_ENTER.has(node.name) && !isPastComment(state, node, pos)) {
      return null;
    }
    if (node.name === "ListItem") {
      const markerLine = state.doc.lineAt(node.from).number;
      return markerLine === state.doc.lineAt(pos).number ? null : node;
    }
  }
  return null;
}

/**
 * Enter on an item's continuation line starts the next item, as in
 * Obsidian: same marker (the next number, an open task box).
 */
export function newItemAfter(target: Target, item: SyntaxNode): boolean {
  const { state } = target;
  const caret = state.selection.main.head;
  const insert =
    state.lineBreak + nextLinePrefix(state.doc.lineAt(item.from).text);
  const added = state.update({ changes: { from: caret, insert } }).state;
  const line = added.doc.lineAt(caret + insert.length).number;
  const numbers = added.changes(
    renumberAround(
      added.doc,
      { first: line, last: line },
      state.tabSize,
      (at) => inLiteralBlock(added, at),
    ),
  );
  const changes = state.changes({ from: caret, insert }).compose(numbers);
  target.dispatch(
    state.update({
      changes,
      selection: EditorSelection.cursor(changes.mapPos(caret, 1)),
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}
