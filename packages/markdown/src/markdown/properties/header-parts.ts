/**
 * A closing fence line: `---` or `...`, then spaces or tabs. It is the one
 * definition of that line, shared with the editor's parser
 * (`dialect/frontmatter.ts`), so a note is frontmatter to both or to neither.
 * Lines end at `\n` only, as the parser's do, and a CRLF note's `\r` ends its
 * line; `\s` would take a no-break space, which the Properties sheet never
 * read as part of a fence. Tested on one line, or found in text at a line
 * start, where it also takes the line break.
 */
export const CLOSING_FENCE = /(?<![^\n])(?:---|\.\.\.)[ \t]*\r?(?:\n|$)/;

/**
 * How much of a note is read to find its header's closing fence: a header
 * whose closing line is not read whole within the first 64 KiB is not a header,
 * and the note is Markdown from its first line. This bounds every search for
 * the fence (the editor's parser runs it on each edit), and, as the one
 * limit, keeps the places that decide whether a note has a header in step.
 */
export const FRONTMATTER_PROBE_MAX = 64 * 1024;

/**
 * Whether a closing line is read whole within the probe: its line break (at
 * `end`, or the end of the note when it has none) is among the first
 * `FRONTMATTER_PROBE_MAX` characters of a note `length` long.
 */
export function readsClosingLine(end: number, length: number): boolean {
  return (
    end < FRONTMATTER_PROBE_MAX ||
    (end === length && length <= FRONTMATTER_PROBE_MAX)
  );
}

/**
 * Locate an Obsidian-style YAML frontmatter fence without loading the YAML
 * package. Callers that only need the body span (or a no-fence fast path)
 * stay off the YAML runtime.
 */
export function headerParts(source: string) {
  // A byte order mark (hosts that read files as text keep it) is the file's
  // encoding, not the note's first line, so it may precede the fence.
  const opening = /^\uFEFF?---\r?\n/.exec(source);
  if (!opening) {
    return undefined;
  }
  const offset = opening[0].length;
  const rest = source.slice(offset, FRONTMATTER_PROBE_MAX);
  const closing = CLOSING_FENCE.exec(rest);
  if (!closing) {
    return undefined;
  }
  const end = offset + closing.index + closing[0].length;
  const lineBreak = closing[0].endsWith("\n") ? 1 : 0;
  if (!readsClosingLine(end - lineBreak, source.length)) {
    return undefined;
  }
  const body = rest.slice(0, closing.index);
  return {
    body,
    // Where the header's text starts: after the byte order mark, if any.
    start: opening[0].startsWith("﻿") ? 1 : 0,
    offset,
    end,
    raw: source.slice(0, end),
    eol: opening[0].endsWith("\r\n") ? "\r\n" : "\n",
  };
}
