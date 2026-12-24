/**
 * What Moment.js writes in a language other than English: from
 * `moment-locale-rules.ts` where that says, else from `Intl`, which follows
 * Moment's locales closely but not everywhere. Each function takes the wall
 * clock time as a `Date` whose UTC fields hold it. Pure: no DOM, VS Code or
 * Node APIs.
 */

import {
  ENGLISH_WEEK,
  LOCALE_RULES,
  OTHER_WEEKS,
  type LocaleRules,
  type WeekRule,
} from "./moment-locale-rules";

const TIME = { hour: "numeric", minute: "2-digit" } as const;
const DATE = { year: "numeric", month: "numeric", day: "numeric" } as const;
const SHORT_DATE = { ...DATE, month: "short" } as const;
const LONG_DATE = { ...DATE, month: "long" } as const;

/** What each of Moment's long date tokens shows. */
const LONG_FORMAT_PARTS: Record<string, Intl.DateTimeFormatOptions> = {
  LT: TIME,
  LTS: { ...TIME, second: "2-digit" },
  L: { ...DATE, month: "2-digit", day: "2-digit" },
  LL: LONG_DATE,
  LLL: { ...LONG_DATE, ...TIME },
  LLLL: { ...LONG_DATE, ...TIME, weekday: "long" },
  l: DATE,
  ll: SHORT_DATE,
  lll: { ...SHORT_DATE, ...TIME },
  llll: { ...SHORT_DATE, ...TIME, weekday: "short" },
};

/** The order of `LocaleRules.formats`. */
const FORMAT_TOKENS = ["LT", "LTS", "L", "LL", "LLL", "LLLL"];

export function localeRules(language: string): LocaleRules | undefined {
  return LOCALE_RULES[language.toLowerCase()];
}

/** Where the language's weeks start, for `w`, `gg` and `e`. */
export function weekRule(language = "en"): WeekRule {
  const other = OTHER_WEEKS[language.toLowerCase()];
  return localeRules(language)?.week ?? other ?? ENGLISH_WEEK;
}

function formatter(
  language: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  // The other tokens write Gregorian years and months, so these do too.
  return new Intl.DateTimeFormat(language, {
    ...options,
    calendar: "gregory",
    timeZone: "UTC",
  });
}

function part(
  format: Intl.DateTimeFormat,
  at: Date,
  type: Intl.DateTimeFormatPartTypes,
): string | undefined {
  return format.formatToParts(at).find((each) => each.type === type)?.value;
}

/** Ideographs, kana and Hangul have no letter case; alphabets mostly do. */
function isCased(text: string): boolean {
  return text.toLowerCase() !== text.toUpperCase();
}

/**
 * The pattern `LT`, `LTS`, `L` to `LLLL` or `l` to `llll` stands for. Where
 * only `Intl` knows the language, its text, in brackets so that none of its
 * letters is read as a token.
 */
export function localLongPattern(
  language: string,
  at: Date,
  token: string,
): string {
  const rules = localeRules(language);
  if (!rules) {
    return `[${formatter(language, LONG_FORMAT_PARTS[token]!).format(at)}]`;
  }
  const own = rules.formats[FORMAT_TOKENS.indexOf(token)];
  // As Moment, a lower-case format is the upper-case one with shorter names
  // and numbers.
  return (
    own ??
    rules.shortFormats?.[token] ??
    rules.formats[FORMAT_TOKENS.indexOf(token.toUpperCase())]!.replace(
      /MMMM|MM|DD|dddd/g,
      (name) => name.slice(1),
    )
  );
}

/** A day of the month, then the month's name: only spaces and bracketed words between. */
const DAY_BEFORE_MONTH = /D[oD]?(?:\s|\[[^[\]]*\])+MMM/;

/** Whether the pattern asks for the month's name as it reads after a day. */
export function monthFollowsDay(
  language: string | undefined,
  pattern: string,
): boolean {
  const own = language && localeRules(language)?.dayBeforeMonth;
  return (own || DAY_BEFORE_MONTH).test(pattern);
}

/** Where a month's name stands in its pattern. */
export interface MonthContext {
  followsDay: boolean;
  betweenDashes: boolean;
}

function tableMonth(
  rules: LocaleRules | undefined,
  width: "long" | "short",
  { followsDay, betweenDashes }: MonthContext,
): string | undefined {
  if (width === "long") {
    return (followsDay ? rules?.monthsAfterDay : undefined) ?? rules?.months;
  }
  return (
    (followsDay ? rules?.monthsShortAfterDay : undefined) ??
    (betweenDashes ? rules?.monthsShortBetweenDashes : undefined) ??
    rules?.monthsShort
  );
}

/**
 * The month's name. After a day of the month some languages inflect it
 * (Russian `24 декабря`, but `декабрь 2026`).
 */
export function localMonth(
  language: string,
  at: Date,
  { width, ...context }: MonthContext & { width: "long" | "short" },
): string {
  const names = tableMonth(localeRules(language), width, context);
  if (names) {
    return names.split("_")[at.getUTCMonth()]!;
  }
  if (context.followsDay) {
    const withDay = formatter(language, { day: "numeric", month: width });
    const name = part(withDay, at, "month");
    // Chinese and Japanese dates write the month as a number; the pattern
    // asked for its name.
    if (name && !/\p{Nd}/u.test(name)) {
      return name;
    }
  }
  return formatter(language, { month: width }).format(at);
}

export function localWeekday(
  language: string,
  at: Date,
  width: "long" | "short",
): string {
  const names =
    width === "short" ? localeRules(language)?.weekdaysShort : undefined;
  return (
    names?.split("_")[at.getUTCDay()] ??
    formatter(language, { weekday: width }).format(at)
  );
}

/**
 * Moment's `dd`. One ideograph names a day, but one letter of an alphabet
 * does not (German `D` for Donnerstag), so that takes two of the short name's.
 */
export function localShortestWeekday(language: string, at: Date): string {
  const own = localeRules(language)?.weekdaysMin?.split("_")[at.getUTCDay()];
  if (own) {
    return own;
  }
  const narrow = formatter(language, { weekday: "narrow" }).format(at);
  return isCased(narrow)
    ? localWeekday(language, at, "short").slice(0, 2)
    : narrow;
}

/**
 * The language's word for AM or PM; `undefined` where it keeps those. Without
 * a table, only a script without letter case is taken to have its own word.
 */
export function localMeridiem(language: string, at: Date): string | undefined {
  const rules = localeRules(language);
  if (rules) {
    return rules.meridiem?.(at.getUTCHours(), at.getUTCMinutes());
  }
  const twelveHour = formatter(language, { hour: "numeric", hourCycle: "h12" });
  const period = part(twelveHour, at, "dayPeriod");
  return period && !isCased(period) ? period : undefined;
}
