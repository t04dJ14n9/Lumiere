import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** A scheme and no spaces, as Obsidian tells a URL: https:, mailto:, file:… */
const URL = /^[a-z][a-z\d+.-]*:\S+$/iu;
const UNSAFE = /^(?:javascript|vbscript|data):/iu;

/** Where link syntax is literal text, however much of it is selected. */
const LITERAL_BLOCKS = new Set([
  "FencedCode",
  "CodeBlock",
  "Frontmatter",
  "HTMLBlock",
]);
/** Where it is literal inside, while the whole span can still be linked. */
const LITERAL_SPANS = new Set([
  "InlineCode",
  "InlineMath",
  "MathBlock",
  "WikiLink",
  "WikiEmbed",
  "HTMLTag",
]);
/** An address: the pasted URL replaces it. */
const ADDRESSES = new Set(["URL", "Autolink"]);

/** Whether the selection is part of something a Markdown link would break. */
function refusesLink(
  state: EditorState,
  { from, to }: { from: number; to: number },
): boolean {
  const tree = syntaxTree(state);
  // Both ends: a selection may start in plain text and stop inside code.
  for (const end of [tree.resolveInner(from, 1), tree.resolveInner(to, -1)]) {
    for (let node: typeof end | null = end; node; node = node.parent) {
      const isSelected = from <= node.from && to >= node.to;
      const isExactly = node.from === from && node.to === to;
      if (LITERAL_SPANS.has(node.name) && !isSelected) {
        return true;
      }
      if (
        (LITERAL_BLOCKS.has(node.name) || ADDRESSES.has(node.name)) &&
        (!isSelected || isExactly)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Pasting a URL over selected text links the text and selects the link, as
 * in Obsidian. Selections across lines or inside code, frontmatter, math or a
 * link's address or HTML, and pasted text that is not a URL, paste as usual; script and data URLs never become links.
 */
export function linkPaste(
  state: EditorState,
  text: string,
): TransactionSpec | undefined {
  const { ranges } = state.selection;
  if (
    !URL.test(text) ||
    UNSAFE.test(text) ||
    ranges.some(
      (range) =>
        range.empty ||
        state.doc.lineAt(range.from).number !==
          state.doc.lineAt(range.to).number ||
        refusesLink(state, range),
    )
  ) {
    return undefined;
  }
  return {
    ...state.changeByRange((range) => {
      const insert = `[${state.sliceDoc(range.from, range.to)}](${text})`;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(range.from, range.from + insert.length),
      };
    }),
    userEvent: "input.paste",
  };
}

export const linkPasteHandler = EditorView.domEventHandlers({
  paste(event, view) {
    if (event.defaultPrevented || view.state.readOnly) {
      return false;
    }
    const spec = linkPaste(
      view.state,
      event.clipboardData?.getData("text/plain") ?? "",
    );
    if (!spec) {
      return false;
    }
    event.preventDefault();
    view.dispatch(spec);
    return true;
  },
});
