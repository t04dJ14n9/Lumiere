/**
 * The text of a note as its Find bar compares it, as Obsidian 1.16.2 does
 * (read in 1.16.2), and the matches in it.
 *
 * Case and accents are ignored (`fuzzy-fold.ts`), and so are the combining
 * marks after a letter, which belong to the match. A match starts and ends
 * between characters of the note, never inside one: `ss` finds `ß` but `s`
 * does not. Kana and Hangul compare decomposed, so `が` finds the decomposed
 * `が` and, being one character, a precomposed `が` is not found by `か`.
 * Other scripts compare as written.
 *
 * Only the kana and Hangul that could be part of a match are decomposed
 * (`composedIn`): decomposing all of a long Japanese or Korean note took
 * most of a second.
 */

import { foldedChar } from "./fuzzy-fold";

export interface Match {
  from: number;
  to: number;
}

/** A combining mark that can be ignored; marks of other blocks never are. */
const MARK = /^[\u0300-\u036f]$/u;
/** The Greek iota subscript, ignored only after α, η and ω. */
const IOTA_SUBSCRIPT = "\u0345";
/** Accented letters and marks, which may compare differently than written. */
const ACCENTED = "\u00c0-\u212b";
/** Kana and Hangul syllables, as the inside of a character class. */
export const KANA_AND_HANGUL = "\u3040-\u30ff\uac00-\ud7a3";
const KANA_OR_HANGUL = new RegExp(`^[${KANA_AND_HANGUL}]$`, "u");
/** Lower-case forms of another letter: final sigma, long s, symbol variants. */
const VARIANTS = /[µſςϐϑϕϖϰϱϵ]/gu;

/** Whether the mark at `at` follows a letter and so is not compared. */
function isIgnoredMark(text: string, at: number): boolean {
  let base = at - 1;
  while (base >= 0 && MARK.test(text[base]!)) {
    base--;
  }
  if (base < 0) {
    return false;
  }
  // A letter outside the BMP ends in its low surrogate.
  const pair = base > 0 ? text.codePointAt(base - 1)! : 0;
  const letter =
    pair > 0xffff ? String.fromCodePoint(pair) : (text[base] as string);
  if (text[at] === IOTA_SUBSCRIPT) {
    return /^[αηω]/iu.test(letter.normalize("NFD"));
  }
  return /\p{L}/u.test(letter);
}

/**
 * Where each position of a folded text came from. Only the places where the
 * two stop running in step are kept, so plain text costs nothing.
 */
class Offsets {
  private readonly folded: number[] = [];
  private readonly source: number[] = [];

  /** From `folded` on, positions count up from `source`. */
  add(folded: number, source: number): void {
    this.folded.push(folded);
    this.source.push(source);
  }

  toSource(position: number): number {
    const at = lastIndexBelow(this.folded, position + 1);
    return at < 0 ? position : this.source[at]! + position - this.folded[at]!;
  }

  /** The folded position of the first character at or after `position`. */
  fromSource(position: number): number {
    const at = lastIndexBelow(this.source, position);
    const folded =
      at < 0 ? position : this.folded[at]! + position - this.source[at]!;
    return Math.min(folded, this.folded[at + 1] ?? folded);
  }
}

/** The last index of `sorted` whose value is below `limit`, or -1. */
function lastIndexBelow(sorted: readonly number[], limit: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < limit) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low - 1;
}

export interface FoldOptions {
  caseSensitive: boolean;
  /**
   * Compare combining marks as written: the typed text starts with one, and
   * typed text always finds itself.
   */
  keepsMarks: boolean;
}

function pieceAt(text: string, at: number, keepsMarks: boolean): string {
  const char = text[at]!;
  if (MARK.test(char)) {
    return !keepsMarks && isIgnoredMark(text, at) ? "" : char;
  }
  return KANA_OR_HANGUL.test(char) ? char.normalize("NFD") : foldedChar(char);
}

function foldCase(text: string): string {
  // The only letter that lowers to two, İ, has folded to I already, so
  // positions keep.
  return text
    .toLowerCase()
    .replace(VARIANTS, (letter) => letter.toUpperCase().toLowerCase());
}

/**
 * The precomposed kana and Hangul that a match of the folded `needle` could
 * contain. A match never starts or ends inside a character, so only one whose
 * whole decomposition (two or three units) is in the needle can be part of it.
 */
export function composedIn(needle: string): string {
  const found = new Set<string>();
  for (let from = 0; from < needle.length; from++) {
    for (const length of [2, 3]) {
      // One unit (past the end of the needle) composes nothing.
      const units = needle.slice(from, from + length);
      const composed = units.normalize("NFC");
      if (units.length > 1 && KANA_OR_HANGUL.test(composed)) {
        found.add(composed);
      }
    }
  }
  return [...found].join("");
}

/** A folded text, searched for folded needles, answering in source positions. */
export class FoldedNote {
  readonly text: string;
  private readonly offsets = new Offsets();

  /** `decomposes` is the kana and Hangul of `source` to compare decomposed. */
  constructor(
    source: string,
    { caseSensitive, keepsMarks }: FoldOptions,
    decomposes: string,
  ) {
    // How much longer the folded text is so far.
    let growth = 0;
    const mayChange = new RegExp(`[${ACCENTED}${decomposes}]`, "gu");
    const folded = source.replace(mayChange, (_, index: number) => {
      const piece = pieceAt(source, index, keepsMarks);
      const at = index + growth;
      for (let unit = 1; unit < piece.length; unit++) {
        this.offsets.add(at + unit, index);
      }
      if (piece.length !== 1) {
        growth += piece.length - 1;
        this.offsets.add(at + piece.length, index + 1);
      }
      return piece;
    });
    this.text = caseSensitive ? folded : foldCase(folded);
  }

  /** The match at `at`, unless it starts or ends inside a character. */
  private matchAt(at: number, length: number): Match | undefined {
    const inside = (position: number) =>
      position > 0 &&
      position < this.text.length &&
      this.offsets.toSource(position) === this.offsets.toSource(position - 1);
    if (inside(at) || inside(at + length)) {
      return undefined;
    }
    return {
      from: this.offsets.toSource(at),
      to: this.offsets.toSource(at + length),
    };
  }

  /** The first match starting at or after `from`. */
  next(needle: string, from: number): Match | undefined {
    let at = this.text.indexOf(needle, this.offsets.fromSource(from));
    for (; needle && at >= 0; at = this.text.indexOf(needle, at + 1)) {
      const match = this.matchAt(at, needle.length);
      if (match) {
        return match;
      }
    }
    return undefined;
  }

  /** The last of the counted matches that ends at or before `to`. */
  previous(needle: string, to: number): Match | undefined {
    let last: Match | undefined;
    for (const match of this.counted(needle)) {
      if (match.to > to) {
        break;
      }
      last = match;
    }
    return last;
  }

  /** The counted matches, up to `limit`. */
  all(needle: string, limit: number): Match[] {
    const matches: Match[] = [];
    for (const match of this.counted(needle)) {
      if (matches.length >= limit) {
        break;
      }
      matches.push(match);
    }
    return matches;
  }

  /**
   * The matches the counter counts: from the start of the note, none
   * overlapping the one before. Shift+Enter walks these too, so it never
   * stands on `--` in the middle of `---`.
   */
  private *counted(needle: string): Generator<Match> {
    let at = needle ? this.text.indexOf(needle) : -1;
    while (at >= 0) {
      const match = this.matchAt(at, needle.length);
      if (match) {
        yield match;
      }
      at = this.text.indexOf(needle, at + (match ? needle.length : 1));
    }
  }
}
