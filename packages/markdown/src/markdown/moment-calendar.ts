/**
 * The calendar arithmetic behind the Moment tokens: day of the year, week and
 * week-year. Pure: no DOM, VS Code or Node APIs.
 */

import type { WeekRule } from "./moment-locale-rules";

/** A date without its time; `month` is 0–11. */
interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

/**
 * Midnight UTC of a day. `Date.UTC` reads years 0 to 99 as 1900 to 1999;
 * `setUTCFullYear` takes them as written.
 */
export function utcDay(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

export function dayOfYear(fields: CalendarDay): number {
  const start = utcDay(fields.year, 0, 1).getTime();
  const today = utcDay(fields.year, fields.month, fields.day).getTime();
  return Math.round((today - start) / 86_400_000) + 1;
}

/** The week and week-year of the date under `rule`. */
export function weekOf(
  fields: CalendarDay,
  { start, holds }: WeekRule,
): { year: number; week: number } {
  const date = utcDay(fields.year, fields.month, fields.day);
  const sinceStart = (date.getUTCDay() - start + 7) % 7;
  // The day `7 - holds` after the week's start falls in January 1 to 7 just
  // when the week holds January `holds`, so its year is the week-year and its
  // place in that year counts the weeks. In an ISO week it is the Thursday.
  date.setUTCDate(date.getUTCDate() - sinceStart + 7 - holds);
  const year = date.getUTCFullYear();
  const days = (date.getTime() - utcDay(year, 0, 1).getTime()) / 86_400_000;
  return { year, week: Math.floor(days / 7) + 1 };
}
