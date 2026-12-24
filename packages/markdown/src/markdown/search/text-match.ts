import {
  foldAccents,
  foldedChar,
  foldWithPositions,
  originalRanges,
} from "../../shared/fuzzy-fold";

export type Range = [from: number, to: number];

/**
 * Letters that do not decompose, under the plain spelling a search also finds
 * them by.
 */
const READ_AS: Record<string, string> = {
  d: "đð",
  D: "ĐÐ",
  h: "ħ",
  H: "Ħ",
  i: "ı",
  l: "ł",
  L: "Ł",
  o: "ø",
  O: "Ø",
  ae: "æ",
  AE: "Æ",
  oe: "œ",
  OE: "Œ",
  ss: "ß",
  SS: "ẞ",
  th: "þ",
  TH: "Þ",
};
const PLAIN_SPELLINGS = new Map(
  Object.entries(READ_AS).flatMap(([plain, letters]) =>
    Array.from(letters, (letter) => [letter, plain] as const),
  ),
);

function plainSpelling(char: string): string {
  const bare = foldedChar(char);
  return PLAIN_SPELLINGS.get(bare) ?? bare;
}

/** A text as a search compares it: without accents, and case unless it counts. */
export function comparable(text: string, sensitive: boolean): string {
  const bare = foldAccents(text, plainSpelling);
  return sensitive ? bare : bare.toLowerCase();
}

/** `ranges` of `comparable(text)` as ranges of `text` itself. */
export function writtenRanges(text: string, ranges: Range[]): Range[] {
  const folded = foldWithPositions(text, plainSpelling);
  return folded ? originalRanges(folded, ranges) : ranges;
}

/** Letters and digits, but not of the scripts written without spaces. */
const WORD =
  "(?![\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Hangul}\\p{scx=Tibetan}])[\\p{L}\\p{N}]";
const STARTS_WORD = new RegExp(`^${WORD}`, "u");
const ENDS_WORD = new RegExp(`(?:${WORD})$`, "u");

/**
 * Where `phrase` next occurs in `text` as a quoted search finds it: an end
 * of the phrase that is a letter or digit is not inside a longer word.
 */
export function indexOfPhrase(text: string, phrase: string, from = 0): number {
  const bindsLeft = STARTS_WORD.test(phrase);
  const bindsRight = ENDS_WORD.test(phrase);
  let at = text.indexOf(phrase, from);
  while (at >= 0) {
    const end = at + phrase.length;
    // Two units, to take a whole surrogate pair.
    const isInside =
      (bindsLeft && ENDS_WORD.test(text.slice(Math.max(0, at - 2), at))) ||
      (bindsRight && STARTS_WORD.test(text.slice(end, end + 2)));
    if (!isInside) {
      return at;
    }
    at = at < text.length ? text.indexOf(phrase, at + 1) : -1;
  }
  return -1;
}
