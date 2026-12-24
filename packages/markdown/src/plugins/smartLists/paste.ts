import {
  ChangeSet,
  EditorState,
  Transaction,
  type ChangeSpec,
  type Line,
  type Text,
  type TransactionSpec,
} from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { literalBlockAt } from "../../markdown/literal-blocks";

/** Only a list marker: `- `, `1. `, `- [ ] `, indented or quoted or not. */
const BARE_MARKER = /^[\s>]*(?:[-*+]|\d+[.)])[ \t]+(\[.\][ \t]+)?$/u;
/** A list marker starting pasted text, with its checkbox if it has one. */
const PASTED_MARKER = /^[\s>]*(?:[-*+]|\d+[.)])[ \t]+(\[.\][ \t]+)?/u;

/** Leading `>`s, one of which may open the quote on a list item's line. */
const QUOTE_RUN = /^(?:[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?>)*/u;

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

/** How many quotes the text at `pos` is in. */
function quoteDepthAt(state: EditorState, pos: number): number {
  const tree = ensureSyntaxTree(state, pos + 1, 100) ?? syntaxTree(state);
  let depth = 0;
  let node: SyntaxNode | null = tree.resolveInner(pos, 1);
  for (; node; node = node.parent) {
    if (node.name === "Blockquote") {
      depth++;
    }
  }
  return depth;
}

/** Where each `>` that could be a quote marker ends in a line of text. */
function markerEnds(text: string): number[] {
  const run = QUOTE_RUN.exec(text)?.[0] ?? "";
  return Array.from(run.matchAll(/>/gu), (match) => match.index + 1);
}

/**
 * Where the line's quote markers end. The tree says how many of the leading
 * `>` are markers: in code they are text. Not every block in a quote has a
 * `QuoteMark` node for each of its lines (`$$` math has none), so the text is
 * read for their places.
 */
function quoteMarkEnds(state: EditorState, line: Line): number[] {
  const ends = markerEnds(line.text);
  const last = ends.at(-1);
  if (last === undefined) {
    return [];
  }
  return ends.slice(0, quoteDepthAt(state, line.from + last - 1));
}

/** Text copied out of a quote: its later lines have markers, its first none. */
function isCopiedFromQuote(pasted: string): boolean {
  const [first = "", ...rest] = pasted.split("\n");
  const later = rest.filter((line) => line.trim() !== "");
  return (
    markerEnds(first).length === 0 &&
    later.length > 0 &&
    later.every((line) => markerEnds(line).length > 0)
  );
}

/** One replaced range, before the paste (`A`) and after it (`B`). */
interface Replaced {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

/**
 * Whether every line the selection reaches is quoted `depth` deep. Ending at
 * the very start of a line does not reach it.
 */
function keepsDepth(
  state: EditorState,
  { fromA, toA }: Replaced,
  depth: number,
): boolean {
  const end = state.doc.lineAt(toA);
  const last = toA > fromA && end.from === toA ? end.number - 1 : end.number;
  for (let at = state.doc.lineAt(fromA).number + 1; at <= last; at++) {
    if (quoteMarkEnds(state, state.doc.line(at)).length !== depth) {
      return false;
    }
  }
  return true;
}

/** The markers to add to the lines that the paste started. */
function quoteInsertions(tr: Transaction, range: Replaced): ChangeSpec[] {
  const { fromA, toA, fromB, toB } = range;
  const before = tr.startState.doc;
  const first = before.lineAt(fromA);
  const ends = quoteMarkEnds(tr.startState, first).filter(
    (end) => first.from + end <= fromA,
  );
  const pasted = tr.newDoc.sliceString(fromB, toB);
  if (
    !ends.length ||
    isCopiedFromQuote(pasted) ||
    !keepsDepth(tr.startState, range, ends.length)
  ) {
    return [];
  }
  // A selection of whole lines leaves the line after it as it was.
  const keepsNextLine = toA > fromA && before.lineAt(toA).from === toA;
  const insertions: ChangeSpec[] = [];
  const lastLine = tr.newDoc.lineAt(toB).number;
  for (let at = tr.newDoc.lineAt(fromB).number + 1; at <= lastLine; at++) {
    const line = tr.newDoc.line(at);
    // After a final line break, the line holds what followed the selection.
    const isRemainder = line.from === toB;
    const present = isRemainder ? markerEnds(line.text).length : 0;
    const missing = ends.length - present;
    if ((isRemainder && keepsNextLine) || missing <= 0) {
      continue;
    }
    // A list marker before the `>` becomes spaces, so no new item starts.
    const markers = first.text
      .slice(0, ends[missing - 1])
      .replace(/[^>\t]/gu, " ");
    // No space before a blank pasted line, or where the text has its own.
    const isSpaced = isRemainder ? /^[ \t]/u.test(line.text) : !line.length;
    insertions.push({
      from: line.from,
      insert: isSpaced ? markers : `${markers} `,
    });
  }
  return insertions;
}

/**
 * Lines pasted into a quote or callout stay in it, as in Obsidian 1.16.2: each
 * line after the first gets as many markers as come before the caret.
 */
export const pasteIntoQuote = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent("input.paste")) {
    return tr;
  }
  const insertions: ChangeSpec[] = [];
  tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    insertions.push(...quoteInsertions(tr, { fromA, toA, fromB, toB }));
  }, true);
  if (!insertions.length) {
    return tr;
  }
  const changes = ChangeSet.of(insertions, tr.newDoc.length);
  return [
    tr,
    // Assoc 1 puts a caret at a line's start after the line's new markers.
    { changes, selection: tr.newSelection.map(changes, 1), sequential: true },
  ];
});
