import { t } from "@workshop/l10n";
import type { DateVal, Duration } from "./values";

export const DAY_MS = 86_400_000;
/** A month's days, on average over the Gregorian cycle. */
const DAYS_PER_MONTH = 146_097 / 4800;

type Part = "months" | "days" | "ms";

/** What one of each unit adds: the part, and how much of it. */
const UNITS: Record<string, readonly [Part, number]> = {
  y: ["months", 12],
  year: ["months", 12],
  years: ["months", 12],
  M: ["months", 1],
  month: ["months", 1],
  months: ["months", 1],
  w: ["days", 7],
  week: ["days", 7],
  weeks: ["days", 7],
  d: ["days", 1],
  day: ["days", 1],
  days: ["days", 1],
  h: ["ms", 3_600_000],
  hour: ["ms", 3_600_000],
  hours: ["ms", 3_600_000],
  m: ["ms", 60_000],
  minute: ["ms", 60_000],
  minutes: ["ms", 60_000],
  s: ["ms", 1000],
  second: ["ms", 1000],
  seconds: ["ms", 1000],
};

export function duration(parts: Partial<Duration>): Duration {
  return { months: 0, days: 0, ms: 0, timed: false, ...parts };
}

/**
 * The ISO form's two halves, a number before each unit: what `P` leads to and
 * what `T` does. Unanchored, as Obsidian reads it: any text holding "PT" is one.
 */
const ISO_HALVES = /P((?:\d+[YMWD])*)T((?:\d+[HMS])*)/;
/** The unit each letter names on either side of the `T`, where `M` differs. */
const DATE_LETTERS = { Y: "y", M: "M", W: "w", D: "d" };
const TIME_LETTERS = { H: "h", M: "m", S: "s" };

/** The sum of counts, each of a unit. */
function sumOfUnits(
  counts: Iterable<readonly [count: string, unit: string]>,
): Duration {
  const total = duration({});
  for (const [count, unit] of counts) {
    const [part, size] = UNITS[unit]!;
    total[part] += Number(count) * size;
  }
  return { ...total, timed: total.ms !== 0 };
}

/** The counts of one half of the ISO form, by the letters it may use. */
const countsIn = (half: string, letters: Record<string, string>) =>
  Array.from(
    half.matchAll(/(\d+)([A-Z])/g),
    ([, count, letter]) => [count!, letters[letter!]!] as const,
  );

/** `-3 days`, or the ISO form with its `T`; undefined for any other text. */
export function parseDuration(text: string): Duration | undefined {
  const written = /^(-?\d+) ?([A-Za-z]+)$/.exec(text);
  if (written && Object.hasOwn(UNITS, written[2]!)) {
    const [, count, unit] = written;
    const read = sumOfUnits([[count!, unit!]]);
    // Even `0m` is a time of day.
    return { ...read, timed: UNITS[unit!]![0] === "ms" };
  }
  const iso = ISO_HALVES.exec(text);
  if (!iso) {
    return undefined;
  }
  return sumOfUnits([
    ...countsIn(iso[1]!, DATE_LETTERS),
    ...countsIn(iso[2]!, TIME_LETTERS),
  ]);
}

export function addDurations(a: Duration, b: Duration, sign: 1 | -1): Duration {
  return {
    months: a.months + sign * b.months,
    days: a.days + sign * b.days,
    ms: a.ms + sign * b.ms,
    timed: a.timed || b.timed,
    ...((a.elapsed || b.elapsed) && { elapsed: true as const }),
  };
}

export function scaleDuration(of: Duration, factor: number): Duration {
  return {
    ...of,
    months: of.months * factor,
    days: of.days * factor,
    ms: of.ms * factor,
  };
}

/**
 * `date` moved by a duration. A month or day past the end of its month runs
 * over, and a fraction of one is dropped, as `Date`'s setters do both. Days,
 * hours, minutes and seconds move the clock's reading, whatever the clocks do
 * on the way; time that passed between two dates passes again.
 */
export function shiftDate(date: DateVal, by: Duration, sign: 1 | -1): DateVal {
  const shifted = new Date(date.ms);
  if (by.months) {
    shifted.setMonth(shifted.getMonth() + sign * by.months);
  }
  if (by.days) {
    shifted.setDate(shifted.getDate() + sign * by.days);
  }
  // Not for zero: the setter would leave the second of a repeated hour.
  if (by.elapsed) {
    shifted.setTime(shifted.getTime() + sign * by.ms);
  } else if (by.ms) {
    shifted.setMilliseconds(shifted.getMilliseconds() + sign * by.ms);
  }
  return {
    kind: "date",
    ms: shifted.getTime(),
    dateOnly: date.dateOnly && !by.timed,
  };
}

/** Today's date on a clock that never changes, so days are all alike. */
function steadyToday(nowMs: number): Date {
  const now = new Date(nowMs);
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** How long a duration lasts from today: its months are of different lengths. */
export function lengthMs(of: Duration, nowMs: number): number {
  const start = steadyToday(nowMs);
  const end = new Date(start);
  if (of.months) {
    end.setUTCMonth(end.getUTCMonth() + of.months);
  }
  if (of.days) {
    end.setUTCDate(end.getUTCDate() + of.days);
  }
  return end.getTime() - start.getTime() + of.ms;
}

/** How many months, with a fraction, from today cover `ms`. */
function monthsIn(ms: number, nowMs: number): number {
  const start = steadyToday(nowMs);
  const after = (months: number): number => {
    const date = new Date(start);
    date.setUTCMonth(date.getUTCMonth() + months);
    return date.getTime() - start.getTime();
  };
  let months = Math.trunc(ms / (DAY_MS * DAYS_PER_MONTH));
  while (after(months) > ms) {
    months--;
  }
  while (after(months + 1) <= ms) {
    months++;
  }
  return months + (ms - after(months)) / (after(months + 1) - after(months));
}

const LENGTHS: Record<string, number> = {
  weeks: 7 * DAY_MS,
  days: DAY_MS,
  hours: 3_600_000,
  minutes: 60_000,
  seconds: 1000,
  milliseconds: 1,
};

/** The whole length in `unit`, signed: `(a - b).days`. */
export function durationField(
  of: Duration,
  unit: string,
  nowMs: number,
): number | undefined {
  const name = unit.toLowerCase();
  const ms = lengthMs(of, nowMs);
  if (name === "months" || name === "years") {
    return monthsIn(ms, nowMs) / (name === "years" ? 12 : 1);
  }
  return Object.hasOwn(LENGTHS, name) ? ms / LENGTHS[name]! : undefined;
}

/**
 * A length of time in rounded words, with Moment's thresholds: it has no
 * sign.
 */
export function timeWords(ms: number): string {
  const length = Math.abs(ms);
  const seconds = Math.round(length / 1000);
  const minutes = Math.round(length / 60_000);
  const hours = Math.round(length / 3_600_000);
  if (seconds < 45) {
    return t("a few seconds");
  }
  if (minutes <= 1) {
    return t("a minute");
  }
  if (minutes < 45) {
    return t("{0} minutes", minutes);
  }
  if (hours <= 1) {
    return t("an hour");
  }
  if (hours < 22) {
    return t("{0} hours", hours);
  }
  return calendarWords(length / DAY_MS);
}

function calendarWords(length: number): string {
  const days = Math.round(length);
  const months = Math.round(length / DAYS_PER_MONTH);
  const years = Math.round(length / DAYS_PER_MONTH / 12);
  if (days <= 1) {
    return t("a day");
  }
  if (days < 26) {
    return t("{0} days", days);
  }
  if (months <= 1) {
    return t("a month");
  }
  if (months < 11) {
    return t("{0} months", months);
  }
  return years <= 1 ? t("a year") : t("{0} years", years);
}

/** A duration as text: its own parts, a month taken at its average length. */
export function durationWords(of: Duration): string {
  return timeWords((of.days + of.months * DAYS_PER_MONTH) * DAY_MS + of.ms);
}

/** `3 days ago` or `in 3 days`, for a date `ms` after now. */
export function relativeWords(ms: number): string {
  return ms > 0 ? t("in {0}", timeWords(ms)) : t("{0} ago", timeWords(ms));
}
