/**
 * Moment.js `format()` patterns, as Obsidian's templates and settings use
 * them, in English unless the fields ask for a language (`moment-locale.ts`).
 * Pure: no DOM, VS Code or Node APIs.
 *
 * The pattern is split as Moment splits it: `[text]` is literal, a token
 * after a backslash is literal (`\\YYYY`), a run such as `MMMM` or `Do` is
 * one token, and any other character is written as it is (`T`, `-`, `,`).
 * Moment tokens this formatter does not write (time zone names `z`, years of
 * five and six digits) are written as they are and reported, so a caller can
 * warn instead of inserting a wrong date.
 */

import { dayOfYear, utcDay, weekOf } from "./moment-calendar";
import {
  localeRules,
  localLongPattern,
  localMeridiem,
  localMonth,
  localShortestWeekday,
  localWeekday,
  monthFollowsDay,
  type MonthContext,
} from "./moment-locale";
import { ENGLISH_WEEK, ISO_WEEK, type WeekRule } from "./moment-locale-rules";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// Moment's own token expression (moment/src/lib/format/format.js).
const TOKENS =
  /(\[[^[]*\])|(\\)?([Hh]mm(?:ss)?|Mo|MM?M?M?|Do|DDDo|DD?D?D?|ddd?d?|do?|w[o|w]?|W[o|W]?|Qo?|N{1,5}|YYYYYY|YYYYY|YYYY|YY|y{2,4}|yo?|gg(?:ggg?)?|GG(?:GGG?)?|e|E|a|A|hh?|HH?|kk?|mm?|ss?|S{1,9}|x|X|zz?|ZZ?|.)/g;

/** English long date formats, which Moment expands before formatting. */
const LONG_FORMATS: Record<string, string> = {
  LTS: "h:mm:ss A",
  LT: "h:mm A",
  L: "MM/DD/YYYY",
  LL: "MMMM D, YYYY",
  LLL: "MMMM D, YYYY h:mm A",
  LLLL: "dddd, MMMM D, YYYY h:mm A",
  l: "M/D/YYYY",
  ll: "MMM D, YYYY",
  lll: "MMM D, YYYY h:mm A",
  llll: "ddd, MMM D, YYYY h:mm A",
};

/** The date's fields, local or UTC as the caller chose. */
export interface DateFields {
  year: number;
  /** 0–11. */
  month: number;
  day: number;
  /** 0 (Sunday) – 6. */
  weekday: number;
  hours: number;
  minutes: number;
  seconds: number;
  milliseconds: number;
  /** Minutes east of UTC: +60 for UTC+1. */
  offsetMinutes: number;
  /** Milliseconds since the epoch. */
  time: number;
  /** The language of names and long dates; absent, they are English. */
  language?: string;
}

/** The local fields of a date. */
export function localFields(date: Date): DateFields {
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
    weekday: date.getDay(),
    hours: date.getHours(),
    minutes: date.getMinutes(),
    seconds: date.getSeconds(),
    milliseconds: date.getMilliseconds(),
    offsetMinutes: -date.getTimezoneOffset(),
    time: date.getTime(),
  };
}

/** The UTC fields of a time, written with a `+00:00` offset. */
export function utcFields(ms: number): DateFields {
  const date = new Date(ms);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
    weekday: date.getUTCDay(),
    hours: date.getUTCHours(),
    minutes: date.getUTCMinutes(),
    seconds: date.getUTCSeconds(),
    milliseconds: date.getUTCMilliseconds(),
    offsetMinutes: 0,
    time: ms,
  };
}

export interface Formatted {
  text: string;
  /** Moment tokens written as they are because this formatter lacks them. */
  unsupported: string[];
}

/** Formats `fields` with a Moment pattern. */
export function formatMoment(fields: DateFields, pattern: string): Formatted {
  const unsupported: string[] = [];
  const expanded = pattern.replace(
    /(\[[^[]*\])|(\\)?(LTS|LT|LL?L?L?|l{1,4})/g,
    (match, literal: string | undefined, escape: string | undefined) =>
      literal ?? (escape ? match : longFormat(fields, match)),
  );
  // Read from the expanded pattern, as Moment reads it: `LL` holds a day and
  // a month.
  const month: MonthContext = {
    followsDay: monthFollowsDay(fields.language, expanded),
    betweenDashes: expanded.includes("-MMM-"),
  };
  const text = expanded.replace(
    TOKENS,
    (
      match,
      literal: string | undefined,
      escape: string | undefined,
      token: string,
    ) => {
      if (literal !== undefined) {
        return literal.slice(1, -1);
      }
      // As Moment's removeFormattingTokens: an escaped token, and a
      // backslash with nothing after it, lose the backslash.
      if (escape !== undefined || match === "\\") {
        return token.replace(/\\/g, "");
      }
      const written = writeToken(fields, match, month);
      if (written !== undefined) {
        return written;
      }
      if (/^[A-Za-z]/.test(match) && isMomentToken(match)) {
        unsupported.push(match);
      }
      return match;
    },
  );
  return { text, unsupported: [...new Set(unsupported)] };
}

/** The Moment tokens of a pattern this formatter cannot write. */
export function unsupportedMomentTokens(pattern: string): string[] {
  return formatMoment(utcFields(0), pattern).unsupported;
}

/** Letters Moment reads as a token; any other letter is literal. */
function isMomentToken(token: string): boolean {
  return /^(?:zz?|YYYYY|YYYYYY)$/.test(token);
}

const pad = (value: number, length = 2) =>
  String(Math.abs(value)).padStart(length, "0");

/** `value` as `token` (`Do`, `wo`) writes it in the fields' language. */
function ordinal(fields: DateFields, value: number, token: string): string {
  const language = otherLanguage(fields);
  const rules = language === undefined ? undefined : localeRules(language);
  return rules?.ordinal(value, token.slice(0, -1)) ?? englishOrdinal(value);
}

function englishOrdinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) {
    return `${value}th`;
  }
  const suffix = ["th", "st", "nd", "rd"][value % 10] ?? "th";
  return `${value}${suffix}`;
}

/** What a long date token such as `LL` stands for in the fields' language. */
function longFormat(fields: DateFields, token: string): string {
  const language = otherLanguage(fields);
  if (language === undefined) {
    return LONG_FORMATS[token] ?? token;
  }
  return localLongPattern(language, wallClock(fields), token);
}

function writeToken(
  fields: DateFields,
  token: string,
  month: MonthContext,
): string | undefined {
  return (
    yearToken(fields, token) ??
    eraToken(fields, token) ??
    weekToken(fields, token) ??
    monthToken(fields, token, month) ??
    dayToken(fields, token) ??
    timeToken(fields, token) ??
    zoneToken(fields, token)
  );
}

function yearToken(fields: DateFields, token: string): string | undefined {
  switch (token) {
    case "Y":
      // Moment's `Y`: four digits, or a sign beyond them.
      return fields.year <= 9999 ? pad(fields.year, 4) : `+${fields.year}`;
    case "YYYY":
      return pad(fields.year, 4);
    case "YY":
      return pad(fields.year % 100);
    case "Q":
      return String(Math.floor(fields.month / 3) + 1);
    case "Qo":
      return ordinal(fields, Math.floor(fields.month / 3) + 1, token);
    default:
      return undefined;
  }
}

/** The Gregorian eras, `N`, and the year counted in one, `y`. */
function eraToken(fields: DateFields, token: string): string | undefined {
  const isCommonEra = fields.year > 0;
  if (/^N{1,5}$/.test(token)) {
    if (token === "NNNN") {
      return isCommonEra ? "Anno Domini" : "Before Christ";
    }
    return isCommonEra ? "AD" : "BC";
  }
  const year = isCommonEra ? fields.year : 1 - fields.year;
  if (token === "yo") {
    return ordinal(fields, year, token);
  }
  return /^y{1,4}$/.test(token) ? pad(year, token.length) : undefined;
}

/** ISO weeks (`W`, `GG`) and the language's own (`w`, `gg`). */
function weekToken(fields: DateFields, token: string): string | undefined {
  if (!/^(?:W[Wo]?|GG(?:GGG?)?|w[wo]?|gg(?:ggg?)?)$/.test(token)) {
    return undefined;
  }
  const isIso = /^[WG]/.test(token);
  const { year, week } = weekOf(fields, isIso ? ISO_WEEK : weekRule(fields));
  if (/^g/i.test(token)) {
    return token.length === 2 ? pad(year % 100) : pad(year, token.length);
  }
  if (token.endsWith("o")) {
    return ordinal(fields, week, token);
  }
  return pad(week, token.length);
}

function weekRule(fields: DateFields): WeekRule {
  const language = otherLanguage(fields);
  const rules = language === undefined ? undefined : localeRules(language);
  return rules?.week ?? ENGLISH_WEEK;
}

function monthToken(
  fields: DateFields,
  token: string,
  month: MonthContext,
): string | undefined {
  switch (token) {
    case "M":
      return String(fields.month + 1);
    case "Mo":
      return ordinal(fields, fields.month + 1, token);
    case "MM":
      return pad(fields.month + 1);
    case "MMM":
      return monthName(fields, "short", month);
    case "MMMM":
      return monthName(fields, "long", month);
    default:
      return undefined;
  }
}

function dayToken(fields: DateFields, token: string): string | undefined {
  switch (token) {
    case "D":
      return String(fields.day);
    case "Do":
      return ordinal(fields, fields.day, token);
    case "DD":
      return pad(fields.day);
    case "DDD":
      return String(dayOfYear(fields));
    case "DDDo":
      return ordinal(fields, dayOfYear(fields), token);
    case "DDDD":
      return pad(dayOfYear(fields), 3);
    case "d":
      return String(fields.weekday);
    case "do":
      return ordinal(fields, fields.weekday, token);
    case "dd":
      return shortestWeekdayName(fields);
    case "ddd":
      return weekdayName(fields, "short");
    case "dddd":
      return weekdayName(fields, "long");
    case "E":
      return String(fields.weekday || 7);
    case "e":
      // The weekday counted from the language's first one.
      return String((fields.weekday - weekRule(fields).start + 7) % 7);
    default:
      return undefined;
  }
}

/** The fields' language, when it is not English. */
function otherLanguage({ language }: DateFields): string | undefined {
  return language === undefined || /^en\b/i.test(language)
    ? undefined
    : language;
}

/** The fields as a UTC time, the form `moment-locale` takes. */
function wallClock(fields: DateFields): Date {
  const date = utcDay(fields.year, fields.month, fields.day);
  date.setUTCHours(fields.hours, fields.minutes, fields.seconds);
  return date;
}

function monthName(
  fields: DateFields,
  width: "long" | "short",
  month: MonthContext,
): string {
  const language = otherLanguage(fields);
  if (language !== undefined) {
    return localMonth(language, wallClock(fields), { width, ...month });
  }
  const name = MONTHS[fields.month]!;
  return width === "long" ? name : name.slice(0, 3);
}

function weekdayName(fields: DateFields, width: "long" | "short"): string {
  const language = otherLanguage(fields);
  if (language !== undefined) {
    return localWeekday(language, wallClock(fields), width);
  }
  const name = WEEKDAYS[fields.weekday]!;
  return width === "long" ? name : name.slice(0, 3);
}

/** Moment's `dd`, two letters in English. */
function shortestWeekdayName(fields: DateFields): string {
  const language = otherLanguage(fields);
  return language === undefined
    ? WEEKDAYS[fields.weekday]!.slice(0, 2)
    : localShortestWeekday(language, wallClock(fields));
}

function meridiem(fields: DateFields): string {
  const language = otherLanguage(fields);
  const local =
    language === undefined
      ? undefined
      : localMeridiem(language, wallClock(fields));
  return local ?? (fields.hours < 12 ? "AM" : "PM");
}

function timeToken(fields: DateFields, token: string): string | undefined {
  switch (token) {
    case "m":
      return String(fields.minutes);
    case "mm":
      return pad(fields.minutes);
    case "s":
      return String(fields.seconds);
    case "ss":
      return pad(fields.seconds);
    case "A":
      return meridiem(fields);
    case "a":
      return meridiem(fields).toLowerCase();
    default:
      return (
        hourToken(fields, token) ??
        compactTimeToken(fields, token) ??
        fractionToken(fields, token)
      );
  }
}

function hourToken(fields: DateFields, token: string): string | undefined {
  const twelve = fields.hours % 12 || 12;
  switch (token) {
    case "H":
      return String(fields.hours);
    case "HH":
      return pad(fields.hours);
    case "h":
      return String(twelve);
    case "hh":
      return pad(twelve);
    case "k":
      return String(fields.hours || 24);
    case "kk":
      return pad(fields.hours || 24);
    default:
      return undefined;
  }
}

/** Moment's `Hmm`, `Hmmss`, `hmm` and `hmmss`. */
function compactTimeToken(
  fields: DateFields,
  token: string,
): string | undefined {
  const match = /^([Hh])mm(ss)?$/.exec(token);
  if (!match) {
    return undefined;
  }
  const hours =
    match[1] === "H" ? String(fields.hours) : String(fields.hours % 12 || 12);
  return `${hours}${pad(fields.minutes)}${match[2] ? pad(fields.seconds) : ""}`;
}

function fractionToken(fields: DateFields, token: string): string | undefined {
  if (!/^S{1,9}$/.test(token)) {
    return undefined;
  }
  return pad(fields.milliseconds, 3)
    .padEnd(token.length, "0")
    .slice(0, token.length);
}

function zoneToken(fields: DateFields, token: string): string | undefined {
  switch (token) {
    case "Z":
    case "ZZ": {
      const sign = fields.offsetMinutes < 0 ? "-" : "+";
      const hours = pad(Math.floor(Math.abs(fields.offsetMinutes) / 60));
      const minutes = pad(Math.abs(fields.offsetMinutes) % 60);
      return `${sign}${hours}${token === "Z" ? ":" : ""}${minutes}`;
    }
    case "X":
      return String(Math.floor(fields.time / 1000));
    case "x":
      return String(fields.time);
    default:
      return undefined;
  }
}
