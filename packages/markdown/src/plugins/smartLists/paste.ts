import {
  EditorState,
  Transaction,
  type Line,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import { literalBlockAt } from "../../markdown/literal-blocks";

/** Only a list marker: `- `, `1. `, `- [ ] `, indented or quoted or not. */
const BARE_MARKER = /^[\s>]*(?:[-*+]|\d+[.)])[ \t]+(\[.\][ \t]+)?$/u;
/** A list marker starting pasted text, with its checkbox if it has one. */
const PASTED_MARKER = /^[\s>]*(?:[-*+]|\d+[.)])[ \t]+(\[.\][ \t]+)?/u;

interface Pasted {
  from: number;
  to: number;
  text: Text;
}

/**
 * In a fence and other literal blocks a marker is text, and nothing is dropped.
 * An indented code block does not count: a list line indented with no parent
 * reads as one.
 */
function inFencedText(state: EditorState, line: Line): boolean {
  const block = literalBlockAt(state, line.from + line.text.search(/\S/u));
  return block !== null && block.name !== "CodeBlock";
}

/** The one change a paste made, if it replaced the single selection. */
function pastedAt(tr: Transaction): Pasted | undefined {
  const { ranges, main } = tr.startState.selection;
  if (ranges.length > 1) {
    return undefined;
  }
  let found: Pasted | undefined;
  let count = 0;
  tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    count++;
    if (fromA === main.from && toA === main.to) {
      found = { from: fromA, to: toA, text: tr.newDoc.slice(fromB, toB) };
    }
  });
  return count === 1 ? found : undefined;
}

/**
 * Pasting a list item where only a list marker is before it keeps one marker,
 * as in Obsidian 1.16.2: the line's marker stays and the pasted one goes, but
 * a pasted checkbox takes the place of the line's. The other pasted lines stay
 * as they are (ordered ones are numbered again after).
 */
export const pasteIntoListItem = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input.paste")) {
    return tr;
  }
  const pasted = pastedAt(tr);
  const line = pasted && tr.startState.doc.lineAt(pasted.from);
  const item =
    line && BARE_MARKER.exec(line.text.slice(0, pasted.from - line.from));
  const text = pasted?.text.toString() ?? "";
  const marker = PASTED_MARKER.exec(text);
  if (!pasted || !item || !marker || inFencedText(tr.startState, line)) {
    return tr;
  }
  let from = pasted.from;
  let insert = text.slice(marker[0].length);
  if (marker[1]) {
    // The pasted checkbox, in place of the line's own.
    from -= item[1]?.length ?? 0;
    insert = marker[1] + insert;
  }
  return {
    changes: { from, to: pasted.to, insert },
    selection: { anchor: from + insert.length },
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations: Transaction.userEvent.of("input.paste"),
  } satisfies TransactionSpec;
});
