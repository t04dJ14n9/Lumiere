import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";

/** Blocks whose lines are literal text, whatever Markdown they look like. */
export const LITERAL_BLOCKS: ReadonlySet<string> = new Set([
  "FencedCode",
  "CodeBlock",
  "MathBlock",
  "Frontmatter",
  "HTMLBlock",
  "CommentBlock",
  "ObsidianComment",
]);

/** The literal block holding the text that starts at `pos`, if any. */
export function literalBlockAt(
  state: EditorState,
  pos: number,
): SyntaxNode | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
  while (node && !LITERAL_BLOCKS.has(node.name)) {
    node = node.parent;
  }
  return node;
}

/** Whether the text starting at `pos` lies in a literal block. */
export function inLiteralBlock(state: EditorState, pos: number): boolean {
  return literalBlockAt(state, pos) !== null;
}

/**
 * Whether `pos` follows the closer of the comment `node`. A block node runs to
 * the end of the closer's line, and the text there is ordinary again.
 */
export function isPastComment(
  state: EditorState,
  node: SyntaxNode,
  pos: number,
): boolean {
  if (node.name === "ObsidianComment") {
    return state.sliceDoc(node.from + 2, pos).includes("%%");
  }
  return (
    node.name === "CommentBlock" &&
    state.sliceDoc(node.from, pos).includes("-->")
  );
}
