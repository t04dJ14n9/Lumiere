/**
 * Whether `line` closes a fence of `length` `char`s: up to three spaces, at
 * least that many fence characters, then only whitespace. A hand scan; the
 * regex form backtracks the run against a long whitespace tail.
 */
export function closesFence(
  line: string,
  char: string,
  length: number,
): boolean {
  let i = 0;
  while (i < 3 && line[i] === " ") {
    i++;
  }
  const start = i;
  while (line[i] === char) {
    i++;
  }
  return i - start >= length && line.slice(i).trim() === "";
}

/** The quote, list and indent prefixes a nested fence line starts with. */
const NESTING = /^[\s>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?/;
/** A backtick fence's info string holds no backtick; that is inline code. */
const NESTED_FENCE = /^(?:`{3,}(?!`)(?![^`]*`)|~{3,})/;

/**
 * The fenced code in `text` as character ranges, in quotes and list items
 * too: inline HTML there would show as code. An unclosed fence runs to the end.
 */
export function fencedRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  let open: { marker: string; from: number } | undefined;
  let at = 0;
  for (const line of text.split("\n")) {
    const body = line.replace(NESTING, "");
    if (!open) {
      const fence = NESTED_FENCE.exec(body);
      if (fence) {
        open = { marker: fence[0], from: at };
      }
    } else if (closesFence(body, open.marker[0]!, open.marker.length)) {
      ranges.push([open.from, at + line.length]);
      open = undefined;
    }
    at += line.length + 1;
  }
  if (open) {
    ranges.push([open.from, text.length]);
  }
  return ranges;
}
