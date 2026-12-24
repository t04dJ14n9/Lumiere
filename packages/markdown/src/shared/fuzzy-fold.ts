/**
 * Accent folding for Find, search and fuzzy matching, as Obsidian 1.16.2
 * folds (read in 1.16.2): `cafe` finds `café`, and `café` finds `cafe` a
 * little lower than `café`.
 *
 * A Latin or Greek letter, or Cyrillic `ё`, between U+00C0 and U+212B folds
 * to its canonical decomposition without the combining marks U+0300–U+036F
 * (`é` → `e`, `Å` → `A`); the marks themselves fold to nothing, so a
 * decomposed `é` folds as a precomposed one does. The letters of `SPECIAL`,
 * which have no decomposition, fold to plain letters too, keeping their case.
 * Anything else is kept as written: a ligature such as `ﬃ` stays its own text.
 */

const COMBINING_MARKS = /[\u0300-\u036f]/gu;
const COMBINING_MARK = /^[\u0300-\u036f]$/u;
const LETTER = /^\p{L}/u;
const LATIN_OR_GREEK = /^[\p{Script=Latin}\p{Script=Greek}]/u;
/** `ё` taken apart: the one Cyrillic letter that loses its mark. */
const YO_PARTS = /^[Ее]\u0308$/u;
/** A quick test for text with nothing to fold, the common case. */
const MAY_FOLD = /[\u00c0-\u212b]/u;
const FOLDABLE = /[\u00c0-\u212b]/gu;
const FIRST = 0xc0;
const LAST = 0x212b;

const SPECIAL: Readonly<Record<string, string>> = {
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ð: "d",
  Ð: "D",
  ħ: "h",
  Ħ: "H",
  ı: "i",
  ß: "ss",
  ẞ: "SS",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  þ: "th",
  Þ: "TH",
};

const folds = new Map<string, string>();

/** One UTF-16 unit folded: itself, its bare letters, or nothing for a mark. */
export function foldedChar(char: string): string {
  const code = char.charCodeAt(0);
  if (code < FIRST || code > LAST) {
    return char;
  }
  let folded = folds.get(char);
  if (folded === undefined) {
    folded = foldOf(char);
    folds.set(char, folded);
  }
  return folded;
}

function foldOf(char: string): string {
  if (COMBINING_MARK.test(char)) {
    return "";
  }
  const plain = unaccented(char);
  return SPECIAL[plain] ?? plain;
}

/**
 * `char` without its accent: what is left of its decomposition once a mark is
 * dropped, where that starts with a Latin or Greek letter or `char` is `ё`.
 * Anything else stays as written, so the Kelvin sign is not `K` here.
 */
function unaccented(char: string): string {
  const parts = char.normalize("NFD");
  const bare = parts.replace(COMBINING_MARKS, "");
  if (bare === parts) {
    return char;
  }
  const isAccentedLetter = LETTER.test(bare) && LATIN_OR_GREEK.test(bare);
  return isAccentedLetter || YO_PARTS.test(parts) ? bare : char;
}

/** `text` with its accents folded, case kept. */
export function foldAccents(text: string): string {
  if (!MAY_FOLD.test(text)) {
    return text;
  }
  // Only the units in range are visited: a search folds whole notes, and in
  // most of them that is a few curly quotes.
  return text.replace(FOLDABLE, foldedChar);
}

/**
 * Folded text that remembers where each of its characters came from, so
 * ranges matched in it can be given back in the text as written.
 */
export interface FoldedText {
  text: string;
  /** For each position of `text`, where its character starts in the original. */
  starts: number[];
  /**
   * For each position of `text`, where its character ends in the original,
   * past any combining marks that followed it there.
   */
  ends: number[];
}

/** `text` folded with its positions, or undefined when nothing folds. */
export function foldWithPositions(text: string): FoldedText | undefined {
  if (!MAY_FOLD.test(text)) {
    return undefined;
  }
  let folded = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let at = 0; at < text.length; at++) {
    const piece = foldedChar(text[at]!);
    if (piece === "") {
      // A dropped mark belongs to the letter just before it.
      for (let last = ends.length - 1; ends[last] === at; last--) {
        ends[last] = at + 1;
      }
      continue;
    }
    for (const unit of piece) {
      folded += unit;
      starts.push(at);
      ends.push(at + 1);
    }
  }
  return folded === text ? undefined : { text: folded, starts, ends };
}

/** Ranges of the folded text as ranges of the original, merged where they meet. */
export function originalRanges(
  folded: FoldedText,
  ranges: readonly [number, number][],
): [number, number][] {
  const mapped: [number, number][] = [];
  for (const [from, to] of ranges) {
    const start = folded.starts[from]!;
    const end = folded.ends[to - 1]!;
    const previous = mapped.at(-1);
    if (previous && previous[1] >= start) {
      previous[1] = Math.max(previous[1], end);
    } else {
      mapped.push([start, end]);
    }
  }
  return mapped;
}

/**
 * The query's words that carry an accent, lower-cased and precomposed. A match
 * that does not contain each of them as written ranks a little lower than one
 * that does.
 */
export function accentedWords(query: string): string[] {
  const words: string[] = [];
  let word = "";
  let isAccented = false;
  // The space added at the end closes the last word.
  for (const char of `${query} `) {
    if (!/\s/u.test(char)) {
      word += char;
      isAccented ||= foldedChar(char) !== char;
      continue;
    }
    if (isAccented) {
      words.push(word.toLowerCase().normalize("NFC"));
    }
    word = "";
    isAccented = false;
  }
  return words;
}

/** Whether the matched text, joined, holds every accented word as written. */
export function keepsAccents(
  text: string,
  ranges: readonly [number, number][],
  words: readonly string[],
): boolean {
  const matched = ranges
    .map(([from, to]) => text.slice(from, to))
    .join("")
    .normalize("NFC")
    .toLowerCase();
  return words.every((word) => matched.includes(word));
}
