import {
  foldAccents,
  foldWithPositions,
  originalRanges,
} from "../../shared/fuzzy-fold";

export type Range = [from: number, to: number];

/** A text as a search compares it: without accents, and case unless it counts. */
export function comparable(text: string, sensitive: boolean): string {
  const bare = foldAccents(text);
  return sensitive ? bare : bare.toLowerCase();
}

/** `ranges` of `comparable(text)` as ranges of `text` itself. */
export function writtenRanges(text: string, ranges: Range[]): Range[] {
  const folded = foldWithPositions(text);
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
