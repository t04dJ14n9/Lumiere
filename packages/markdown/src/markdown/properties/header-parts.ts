/**
 * YAML closers can start at any JavaScript line boundary, as the vault index
 * has historically read them. Include the terminator in the body offset.
 */
export const CLOSING_FENCE =
  /^(?:---|\.\.\.)[^\S\r\n\u2028\u2029]*(?:[\r\u2028\u2029]\n?|\n|$)/m;

/** Lezer and CodeMirror split at LF. Other separators can occur inside a line. */
export function closingFenceOnLine(line: string) {
  const prefix = line.slice(0, 4);
  if (/^(?:---|\.\.\.)(?:\s|$)/.test(prefix)) {
    return CLOSING_FENCE.exec(line);
  }
  // An embedded separator needs room for all three marker characters.
  const interior = line.slice(0, -3);
  if (
    interior.includes("\r") ||
    interior.includes("\u2028") ||
    interior.includes("\u2029")
  ) {
    return CLOSING_FENCE.exec(line);
  }
  return null;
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
  const rest = source.slice(opening[0].length);
  const closing = CLOSING_FENCE.exec(rest);
  if (!closing) {
    return undefined;
  }
  const offset = opening[0].length;
  const body = rest.slice(0, closing.index);
  const end = offset + closing.index + closing[0].length;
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

/** A header written as one `{…}` mapping, which cannot hold block style. */
export const isFlowHeader = (body: string): boolean =>
  /^\s*(?:#[^\n]*\n\s*)*\{/.test(body);

/** A `{…}` header written as JSON, its keys in double quotes. */
export const isJsonHeader = (body: string): boolean =>
  /^\s*(?:#[^\n]*\n\s*)*\{\s*"/.test(body);
