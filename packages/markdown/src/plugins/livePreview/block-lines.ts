import type { EditorState, Line } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { InlineContext } from "./api";
import { documentTree } from "./document-tree";
import { revealed } from "./registry";

const LINE_CLASSES: Readonly<Record<string, string>> = {
  Blockquote: "md-quote",
  FencedCode: "md-code-line",
  Table: "md-table-source",
};

/** Marks the lines of quotes, code blocks and tables shown as source. */
export function decorateBlockLines(
  node: SyntaxNodeRef,
  { state, line }: Pick<InlineContext, "state" | "line">,
  visible: { from: number; to: number },
): void {
  const isQuote = node.name === "Blockquote";
  const cls = LINE_CLASSES[node.name];
  // A nested quote's lines are decorated with the outermost quote.
  if (!cls || (isQuote && quoteDepth(node.node) > 1)) {
    return;
  }
  for (
    let pos = Math.max(node.from, visible.from);
    pos <= Math.min(node.to, visible.to);
  ) {
    const current = state.doc.lineAt(pos);
    // A revealed quote line shows its dim `>` in place of the bar.
    const isRevealed = isQuote && revealed(state, current.from, current.to);
    line(
      pos,
      isRevealed ? `${cls} is-revealed` : cls,
      isQuote ? quoteBars(state, current) : undefined,
    );
    pos = current.to + 1;
  }
}

/** The number of quotes around a node, counting the node itself. */
function quoteDepth(node: SyntaxNode | null): number {
  let depth = 0;
  for (let current = node; current; current = current.parent) {
    if (current.name === "Blockquote") {
      depth++;
    }
  }
  return depth;
}

/** Each quote level draws its own bar, as in Obsidian. */
function quoteBars(state: EditorState, line: Line): Record<string, string> {
  const tree = state.field(documentTree);
  const inner = tree.resolveInner(line.to, -1);
  // Counted from the tree: a list marker may come before the `>`s.
  let marks = 0;
  tree.iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      marks += node.name === "QuoteMark" ? 1 : 0;
    },
  });
  // A lazy line writes fewer `>` than it has levels.
  const depth = Math.max(1, quoteDepth(inner));
  const lazy = marks < depth ? `; --quote-marks: ${marks}` : "";
  return { style: `--quote-depth: ${depth}${lazy}` };
}
