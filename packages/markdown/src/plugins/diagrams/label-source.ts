const FRONT_MATTER = /^\s*---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * What is left alone, or looked into, in the order it can start: a `%%{...}%%`
 * directive, a `%%` comment to the end of the line, the free text of
 * `accTitle:` and `accDescr:` (a line, or a `{...}` block), and a
 * double-quoted string. A string runs to its closing quote, over lines, as in
 * Mermaid: pairing the closing quote of a broken label with the next label's
 * opening one would take the arrow between them for text.
 */
export function labelTokens(source: string): RegExp {
  const tokens =
    /%%\{[\s\S]*?\}%%|%%[^\n]*|^[ \t]*accTitle[ \t]*:[^\n]*|^[ \t]*accDescr[ \t]*(?::[^\n]*|\{[^}]*\})|"[^"]*"/gm;
  tokens.lastIndex = FRONT_MATTER.exec(source)?.[0].length ?? 0;
  return tokens;
}

const MATH_SPAN = /\$\$[^"\n]+?\$\$/;

/** Look in quoted labels and ordinary Mermaid text, skipping metadata and comments. */
export function sourceHasMath(source: string): boolean {
  if (!source.includes("$$")) {
    return false;
  }
  const tokens = labelTokens(source);
  let start = tokens.lastIndex;
  for (const token of source.matchAll(tokens)) {
    if (MATH_SPAN.test(source.slice(start, token.index))) {
      return true;
    }
    if (token[0].startsWith('"') && MATH_SPAN.test(token[0])) {
      return true;
    }
    start = token.index + token[0].length;
  }
  return MATH_SPAN.test(source.slice(start));
}
