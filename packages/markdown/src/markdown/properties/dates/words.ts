import type { DatePreferences } from "./preferences";

/** Chinese names the part of the day, each from this hour on. */
const CHINESE_PARTS: readonly (readonly [number, string])[] = [
  [18, "晚上"],
  [13, "下午"],
  [12, "中午"],
  [9, "上午"],
  [6, "早上"],
  [0, "凌晨"],
];
/** Other languages that have several words; Intl knows their hours. */
const MANY_WORDS = new Set(["ru", "uk", "hi", "id"]);

/** A sheet asks for the same few words for every date it draws. */
const intlWords = new Map<string, string>();

function intlWord(language: string, hour: number, isFlexible: boolean): string {
  const key = `${language}|${hour}|${isFlexible}`;
  let word = intlWords.get(key);
  if (word === undefined) {
    word =
      new Intl.DateTimeFormat(language, {
        hour: "numeric",
        hourCycle: "h12",
        timeZone: "UTC",
        ...(isFlexible && { dayPeriod: "short" }),
      })
        .formatToParts(new Date(Date.UTC(2024, 0, 1, hour)))
        .find((part) => part.type === "dayPeriod")?.value ??
      (hour < 12 ? "AM" : "PM");
    intlWords.set(key, word);
  }
  return word;
}

/**
 * The word for AM or PM in the display language. With the hour (0-23) it
 * names the part of the day where the language does.
 */
export function periodWord(
  language: string,
  hour: number,
  isPartOfDay = true,
): string {
  const base = language.toLowerCase().split("-")[0]!;
  if (!isPartOfDay) {
    return intlWord(language, hour, false);
  }
  if (base === "zh") {
    return CHINESE_PARTS.find(([from]) => hour >= from)![1];
  }
  return intlWord(language, hour, MANY_WORDS.has(base));
}

export interface PeriodWord {
  /** Lower case, without dots or spaces, as it is matched. */
  text: string;
  /** The hours of the day the word names. */
  hours: ReadonlySet<number>;
}

export const plainWord = (word: string): string =>
  word.toLowerCase().replace(/[.\s\u200e\u200f]/g, "");

const known = new Map<string, readonly PeriodWord[]>();

/** Every word that sets AM or PM: the display language's and the locale's. */
export function periodWords({
  language,
  locale,
}: DatePreferences): readonly PeriodWord[] {
  const key = `${language}|${locale}`;
  let words = known.get(key);
  if (!words) {
    const hours = new Map<string, Set<number>>();
    const add = (word: string, hour: number) => {
      const text = plainWord(word);
      hours.set(text, (hours.get(text) ?? new Set()).add(hour));
    };
    for (let hour = 0; hour < 24; hour++) {
      add(hour < 12 ? "am" : "pm", hour);
      add(periodWord(language, hour), hour);
      for (const from of [language, locale]) {
        add(periodWord(from, hour, false), hour);
      }
    }
    words = [...hours].map(([text, named]) => ({ text, hours: named }));
    known.set(key, words);
  }
  return words;
}

/**
 * Whether an hour on the 12-hour clock is PM under a word: a part of the day
 * that reaches across midnight (night) holds both, so the hour decides.
 */
export function isPmFor(
  hours: ReadonlySet<number>,
  hour: number | undefined,
): boolean {
  const morning = hour === undefined ? undefined : hour % 12;
  if (morning !== undefined && hours.has(morning)) {
    return false;
  }
  if (morning !== undefined && hours.has(morning + 12)) {
    return true;
  }
  // No hour to decide: where most of the word's hours are.
  return [...hours].filter((named) => named >= 12).length * 2 > hours.size;
}
