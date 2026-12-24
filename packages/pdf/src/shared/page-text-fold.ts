/**
 * Page text folded for matching, the way Chrome matches a text fragment:
 * case and whitespace differences do not matter. A page's text has a line
 * break between its lines, while the quote a link carries is written on one
 * line, with single spaces, so neither side can be compared as it is.
 * Between characters of a script written without spaces even that single
 * space is dropped: a line wraps inside a sentence there, and links already
 * in notes write a space at the wrap.
 */

/** Characters that carry no text: they vanish from the folded text. */
const INVISIBLE = new Set([
  "­", // soft hyphen
  "​", // zero-width space
  "⁠", // word joiner
  "﻿", // byte order mark
  "￾",
  "￿",
]);

const WHITESPACE = /\s/u;

/**
 * The scripts written without spaces between words: CJK radicals, symbols and
 * punctuation, kana, Bopomofo, ideographs (and their extensions), compatibility
 * ideographs and the full-width forms.
 */
export const UNSPACED =
  "\\u2E80-\\u2FDF\\u3000-\\u30FF\\u3100-\\u312F\\u3190-\\u31FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u{20000}-\\u{323AF}";
const UNSPACED_CHARACTER = new RegExp(`[${UNSPACED}]`, "u");

/** Characters [start, end) of a text. */
export interface TextRange {
  start: number;
  end: number;
}

export interface FoldedText {
  /** The raw text this was folded from. */
  readonly raw: string;
  /**
   * Lower case, with each run of whitespace one space, none at either end or
   * between characters of unspaced scripts. Its length differs from the raw
   * text's.
   */
  readonly text: string;
  /** `rawIndex[i]` is where folded character `i` starts in the raw text. */
  readonly rawIndex: readonly number[];
}

/**
 * Fold `raw` for matching. A whitespace run that is kept is mapped to where
 * it starts, and a lower-cased character that grows into several is mapped to
 * where it started, so a match can always be traced back to the characters it
 * covers.
 */
export function foldText(raw: string): FoldedText {
  let text = "";
  const rawIndex: number[] = [];
  let spaceAt: number | undefined;
  let offset = 0;
  let previous = "";
  for (const char of raw) {
    const at = offset;
    offset += char.length;
    if (INVISIBLE.has(char)) {
      continue;
    }
    if (WHITESPACE.test(char)) {
      spaceAt ??= at;
      continue;
    }
    // A space is only emitted once the next real character shows it is not
    // trailing, so the folded text never starts or ends with one.
    const joins =
      UNSPACED_CHARACTER.test(previous) && UNSPACED_CHARACTER.test(char);
    if (spaceAt !== undefined && text && !joins) {
      text += " ";
      rawIndex.push(spaceAt);
    }
    spaceAt = undefined;
    previous = char;
    const lower = char.toLowerCase();
    text += lower;
    for (let unit = 0; unit < lower.length; unit++) {
      rawIndex.push(at);
    }
  }
  return { raw, text, rawIndex };
}

/**
 * The raw characters [start, end) a folded range covers: from the first
 * folded character's start to the end of the last one's character.
 */
export function rawRangeOf(
  folded: FoldedText,
  start: number,
  end: number,
): TextRange {
  const first = folded.rawIndex[start] ?? 0;
  const last = folded.rawIndex[end - 1] ?? first;
  const lastLength = (folded.raw.codePointAt(last) ?? 0) > 0xffff ? 2 : 1;
  return { start: first, end: last + lastLength };
}

/**
 * `raw` as a reader sees it: each run of whitespace one space, no space at
 * either end, and the characters that carry no text left out. Unlike the
 * folded text it keeps the case, and the space where a Chinese or Japanese line
 * wraps, so a quote in a link reads as the page does.
 */
export function readableText(raw: string): string {
  let text = "";
  let spaced = false;
  for (const char of raw) {
    if (INVISIBLE.has(char)) {
      continue;
    }
    if (WHITESPACE.test(char)) {
      spaced = true;
      continue;
    }
    text += (spaced && text ? " " : "") + char;
    spaced = false;
  }
  return text;
}
