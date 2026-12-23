import { syntaxTree } from "@codemirror/language";
import { ChangeSet, type EditorState, type Text } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { dropLines } from "./drop-lines";

interface Span {
  from: number;
  to: number;
}

/**
 * The fences around the block of `kind` that `position` is in: a fenced
 * block's opening line from its ``` on and its closing ```, or a formula's
 * two `$$`.
 */
type Fences = (state: EditorState, position: number) => Span[];

function nodesOnLine(
  state: EditorState,
  position: number,
  names: readonly string[],
): SyntaxNode[] {
  const line = state.doc.lineAt(position);
  const found: SyntaxNode[] = [];
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (
        names.includes(node.name) &&
        node.from <= line.to &&
        node.to >= line.from
      ) {
        found.push(node.node);
      }
    },
  });
  return found;
}

const codeFences: Fences = (state, position) => {
  const [block] = nodesOnLine(state, position, ["FencedCode"]);
  const [open, close] = block?.getChildren("CodeMark") ?? [];
  if (!open) {
    return [];
  }
  const opening = { from: open.from, to: state.doc.lineAt(open.from).to };
  return close ? [opening, close] : [opening];
};

const mathFences: Fences = (state, position) => {
  const block = nodesOnLine(state, position, ["MathBlock", "InlineMath"]).find(
    ({ name, from, to }) => {
      const start = name === "MathBlock" ? state.doc.lineAt(from).from : from;
      return (
        state.sliceDoc(from, from + 2) === "$$" &&
        start <= position &&
        position <= to
      );
    },
  );
  if (!block) {
    return [];
  }
  const { from, to } = block;
  const opening = { from, to: from + 2 };
  const isClosed = to - 2 >= opening.to && state.sliceDoc(to - 2, to) === "$$";
  return isClosed ? [opening, { from: to - 2, to }] : [opening];
};

/** The lines `cut` changed that hold nothing but blanks and quote markers. */
function bareLines(cut: ChangeSet, doc: Text): number[] {
  const numbers = new Set<number>();
  cut.iterChangedRanges((_fromA, _toA, from) => {
    const line = doc.lineAt(from);
    if (/^[\s>]*$/u.test(line.text)) {
      numbers.add(line.number);
    }
  });
  return [...numbers];
}

/**
 * The edit that turns the blocks of `kind` holding a selection's head back
 * into their text. Undefined, so that the caller inserts a block, when the
 * main selection's head is in none.
 */
export function removeFences(
  state: EditorState,
  kind: "code" | "math",
): { changes: ChangeSet } | undefined {
  const fences = kind === "code" ? codeFences : mathFences;
  if (fences(state, state.selection.main.head).length === 0) {
    return undefined;
  }
  // Two heads in one block give its fences twice; a change set cuts them once.
  const cut = state.changes(
    state.selection.ranges.flatMap(({ head }) => fences(state, head)),
  );
  const doc = cut.apply(state.doc);
  const drops = ChangeSet.of(dropLines(doc, bareLines(cut, doc)), doc.length);
  return { changes: cut.compose(drops) };
}
