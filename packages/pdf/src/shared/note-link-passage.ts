/**
 * How Copy Link for Notes names a selected passage in a link's text directive
 * (`:~:text=…`): short enough to read in a note, exact enough that the viewer
 * paints the passage that was selected and no other.
 *
 * A passage of about ten words or fewer is named whole (`text=<passage>`);
 * a longer one by its two ends (`text=<start>,<end>`), about five words of
 * each, or eight characters where the script has no spaces (Chinese, Japanese:
 * a character weighs 5/8 of a word). The middle is skipped, so the link stays
 * short while the viewer still finds the whole passage between the ends.
 *
 * The viewer resolves a link to the first place on the page that its start
 * matches and the first place after that which its end matches
 * (`pdf-backlink-resolve.ts`). A page often repeats a phrase, so each name is
 * tried against the page's own text with that same resolver, and the end that
 * resolved wrongly grows a word (or character) at a time until it resolves to
 * the selected range. A short passage that an earlier one repeats exactly
 * cannot grow into anything else, so it takes the words before it as a
 * `prefix`, and so does a long one whose ends cannot be told apart from
 * another passage's, if it is not more than about twenty words; a longer one
 * is not named at all: its link is the page's.
 *
 * Pure: it works on the page's string and the selected range of it. The
 * webview, which has the page text, runs it when it reports a selection.
 */
import {
  foldText,
  rawRangeOf,
  readableText,
  type FoldedText,
  type TextRange,
} from "./page-text-fold";
import {
  findFoldedFragment,
  type TextFragmentQuery,
} from "./pdf-backlink-resolve";

/** What each end of a long passage names: about five words. */
const END_WEIGHT = 5;
/** A character of a script written without spaces: eight make an end. */
const UNSPACED_WEIGHT = END_WEIGHT / 8;
/** At most this much text goes before a short passage that needs telling apart. */
const MAX_PREFIX_WEIGHT = 2 * END_WEIGHT;
/** An end that has to grow to be told apart stops at this much text. */
const MAX_END_WEIGHT = 4 * END_WEIGHT;
/** A passage whose ends fail is named whole only up to this much text. */
const MAX_WHOLE_WEIGHT = 4 * END_WEIGHT;

/**
 * The scripts written without spaces between words: CJK radicals, symbols and
 * punctuation, kana, Bopomofo, ideographs (and their extensions), compatibility
 * ideographs and the full-width forms.
 */
const UNSPACED =
  "\\u2E80-\\u2FDF\\u3000-\\u30FF\\u3100-\\u312F\\u3190-\\u31FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u{20000}-\\u{323AF}";
/** A character of those scripts is a unit of its own; any other run of non-space characters is a word. */
const UNIT = new RegExp(`([${UNSPACED}])|[^\\s${UNSPACED}]+`, "gu");

/** A word, or a character of an unspaced script, at [start, end) of the folded text. */
interface Unit {
  start: number;
  end: number;
  weight: number;
}

/**
 * The link text for the part of `pageText` in `selected` (offsets into it),
 * or undefined when nothing but spaces is selected.
 */
export function passageFragment(
  pageText: string,
  selected: TextRange,
): TextFragmentQuery | undefined {
  const page = foldText(pageText);
  const range = foldedRange(page, selected);
  if (!range) {
    return undefined;
  }
  const units = unitsIn(page.text, range.start, range.end);
  const weight = weighed(units);
  if (weight <= 2 * END_WEIGHT) {
    return wholeFragment(page, range, units);
  }
  return (
    endsFragment(page, range, units) ??
    (weight <= MAX_WHOLE_WEIGHT ? wholeFragment(page, range, units) : undefined)
  );
}

/** `selected` in the folded text's offsets, without the spaces at its ends. */
function foldedRange(
  page: FoldedText,
  { start, end }: TextRange,
): TextRange | undefined {
  let from = firstAtOrAfter(page.rawIndex, start);
  let to = firstAtOrAfter(page.rawIndex, end);
  while (page.text[from] === " ") {
    from++;
  }
  while (to > from && page.text[to - 1] === " ") {
    to--;
  }
  return from < to ? { start: from, end: to } : undefined;
}

/** The first index whose value is at least `value`, in a list that never decreases. */
function firstAtOrAfter(values: readonly number[], value: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle]! < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

function unitsIn(text: string, from: number, to: number): Unit[] {
  return [...text.slice(from, to).matchAll(UNIT)].map((match) => ({
    start: from + match.index,
    end: from + match.index + match[0].length,
    weight: match[1] === undefined ? 1 : UNSPACED_WEIGHT,
  }));
}

function weighed(units: readonly Unit[]): number {
  return units.reduce((sum, unit) => sum + unit.weight, 0);
}

/** How many of `units`, counted from the front, make about `END_WEIGHT`. */
function endLength(units: readonly Unit[]): number {
  let weight = 0;
  let count = 0;
  while (count < units.length && weight < END_WEIGHT) {
    weight += units[count]!.weight;
    count++;
  }
  return count;
}

/** The page's text from the start of unit `from` to the end of unit `to`, as a link writes it. */
function textBetween(
  page: FoldedText,
  from: Unit | undefined,
  to: Unit | undefined,
): string {
  if (!from || !to) {
    return "";
  }
  const raw = rawRangeOf(page, from.start, to.end);
  return readableText(page.raw.slice(raw.start, raw.end));
}

/**
 * `start,end`: the first and last words of the passage, each grown until the
 * viewer resolves the pair to exactly the selected range. Undefined when the
 * two ends have met, or grown past `MAX_END_WEIGHT`, without it.
 */
function endsFragment(
  page: FoldedText,
  range: TextRange,
  units: readonly Unit[],
): TextFragmentQuery | undefined {
  let head = endLength(units);
  let tail = endLength([...units].reverse());
  const grown = (): boolean =>
    head + tail < units.length &&
    weighed(units.slice(0, head)) <= MAX_END_WEIGHT &&
    weighed(units.slice(units.length - tail)) <= MAX_END_WEIGHT;
  while (grown()) {
    const query = {
      textStart: textBetween(page, units[0], units[head - 1]),
      textEnd: textBetween(page, units[units.length - tail], units.at(-1)),
    };
    const found = findFoldedFragment(page, query);
    if (found?.start === range.start && found.end === range.end) {
      return query;
    }
    // A start that is not the selection's own is the fault; else the end is.
    if (found?.start === range.start) {
      tail++;
    } else {
      head++;
    }
  }
  return undefined;
}

/**
 * The passage as one piece of text; with the words before it when the page
 * says the same thing earlier, so the viewer does not stop there. Undefined
 * when even those cannot tell the two apart: the page's link then.
 */
function wholeFragment(
  page: FoldedText,
  range: TextRange,
  units: readonly Unit[],
): TextFragmentQuery | undefined {
  const query = { textStart: textBetween(page, units[0], units.at(-1)) };
  if (findFoldedFragment(page, query)?.start === range.start) {
    return query;
  }
  const before = unitsIn(page.text, 0, range.start);
  let weight = 0;
  for (let count = 1; count <= before.length; count++) {
    weight += before.at(-count)!.weight;
    if (weight > MAX_PREFIX_WEIGHT) {
      break;
    }
    const prefix = textBetween(page, before.at(-count), before.at(-1));
    if (findFoldedFragment(page, { ...query, prefix })?.start === range.start) {
      return { ...query, prefix };
    }
  }
  return undefined;
}
