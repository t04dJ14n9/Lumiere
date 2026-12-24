import type { EditorState, TransactionSpec } from "@codemirror/state";

/** A wikilink, embed, Markdown link or image with nothing written in it. */
const EMPTY_BRACKETS = /!?\[(?:\[\]\]|\]\(\))/gu;

/** The empty link the caret at `position` is waiting to have filled in. */
function emptyLinkAround(
  state: EditorState,
  position: number,
): { from: number; to: number } | undefined {
  const line = state.doc.lineAt(position);
  const caret = position - line.from;
  for (const { 0: text, index } of line.text.matchAll(EMPTY_BRACKETS)) {
    // `![]()` is an image, not a link, but the `[]()` after its `!` must not
    // be read as one either: matching the `!` with it rules out both.
    if (text === "![]()") {
      continue;
    }
    // Where the two halves of a wikilink meet, or either of the two places to
    // type in a Markdown link: its label and its target.
    const places = text.endsWith("]]")
      ? [text.length - 2]
      : [1, text.length - 1];
    if (places.includes(caret - index)) {
      return { from: line.from + index, to: line.from + index + text.length };
    }
  }
  return undefined;
}

/**
 * The edit that removes the empty links the carets are in, for the commands
 * that would otherwise write a link there. Undefined, so that they do, unless
 * every selection is a caret inside one.
 */
export function emptyLinkRemoval(
  state: EditorState,
): TransactionSpec | undefined {
  const links = state.selection.ranges.map((range) =>
    range.empty ? emptyLinkAround(state, range.head) : undefined,
  );
  return links.every((link) => link !== undefined)
    ? { changes: links, userEvent: "delete" }
    : undefined;
}
