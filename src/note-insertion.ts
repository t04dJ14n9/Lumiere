/** A note's properties block at its very top. */
const PROPERTIES = /^---[ \t]*\n(?:[\s\S]*?\n)??---[ \t]*(?=\n|$)/;

/**
 * Where `text` goes in a note whose cursor is at `head`, as a paragraph of
 * its own: after the cursor's line when that has text, in its place when it
 * is empty, and never inside the properties. The cursor lands under the
 * text, or at its end when it ends mid-line (a callout's comment line).
 * `note` has `\n` line ends.
 */
export function planInsertion(
  note: string,
  head: number,
  text: string,
): { from: number; to: number; insert: string; caret: number } {
  const properties = PROPERTIES.exec(note)?.[0].length ?? 0;
  const at = Math.max(head, properties);
  const start = at === 0 ? 0 : note.lastIndexOf("\n", at - 1) + 1;
  const newline = note.indexOf("\n", at);
  const end = newline < 0 ? note.length : newline;
  const hasText = note.slice(start, end).trim() !== "";
  const from = hasText ? end : start;
  const previousLine = note
    .slice(0, Math.max(start - 1, 0))
    .split("\n")
    .at(-1)!;
  const gap = previousLine.trim() ? "\n" : "";
  const before = hasText ? "\n\n" : gap;
  const nextLine = newline < 0 ? "" : note.slice(end + 1).split("\n", 1)[0]!;
  const after = nextLine.trim() ? "\n" : "";
  return {
    from,
    to: end,
    insert: `${before}${text}${after}`,
    caret: from + before.length + text.length,
  };
}
