import type { DatePreferences } from "./preferences";
import { WEEK_STARTS } from "./preferences";
import { daysIn } from "./value";

export interface Day {
  year: number;
  month: number;
  day: number;
}

export interface CalendarCell extends Day {
  /** A day of the month before or after the one shown. */
  isOutside: boolean;
}

/** The calendar's first column, Sunday 0 to Saturday 6. */
export function firstWeekday({
  firstDayOfWeek,
  locale,
}: Pick<DatePreferences, "firstDayOfWeek" | "locale">): number {
  if (firstDayOfWeek !== "default") {
    return WEEK_STARTS.indexOf(firstDayOfWeek) - 1;
  }
  type WeekInfo = { firstDay?: number };
  const info = new Intl.Locale(locale) as Intl.Locale & {
    weekInfo?: WeekInfo;
    getWeekInfo?(): WeekInfo;
  };
  // Intl counts Monday 1 to Sunday 7.
  return ((info.getWeekInfo?.() ?? info.weekInfo)?.firstDay ?? 7) % 7;
}

/** `Date.UTC` would read a year below 100 as 1900 and something. */
export function utc({ year, month, day }: Day): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function fromUtc(date: Date): Day {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

/** The calendar stops at the years a stored date can name. */
const isStorable = ({ year }: Day) => year >= 0 && year <= 9999;

const addDays = (from: Day, days: number): Day =>
  fromUtc(utc({ ...from, day: from.day + days }));

export const sameDay = (a: Day, b: Day): boolean =>
  a.year === b.year && a.month === b.month && a.day === b.day;

/** Six weeks around a month; a cell past year 0 or 9999 is undefined. */
export function monthCells(
  year: number,
  month: number,
  firstDay: number,
): (CalendarCell | undefined)[] {
  const first = { year, month, day: 1 };
  const lead = (utc(first).getUTCDay() - firstDay + 7) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const day = addDays(first, index - lead);
    return isStorable(day)
      ? { ...day, isOutside: day.month !== month }
      : undefined;
  });
}

/** The same day `months` away, or that month's last day; none past the ends. */
export function addMonths(from: Day, months: number): Day | undefined {
  // The first of a month is in every month, so the date rolls the years over.
  const first = utc({ ...from, month: from.month + months, day: 1 });
  const { year, month } = fromUtc(first);
  const day = { year, month, day: Math.min(from.day, daysIn(year, month)) };
  return isStorable(day) ? day : undefined;
}

export interface CalendarKey {
  key: string;
  shiftKey: boolean;
}

/**
 * The day a key moves to from `from`: arrows by a day or a week, Home and End
 * to the week's ends, Page Up and Down by a month, with Shift by a year.
 * Undefined for any other key, and past the calendar's ends.
 */
export function movedDay(
  from: Day,
  { key, shiftKey }: CalendarKey,
  week: { firstDay: number; isRightToLeft: boolean },
): Day | undefined {
  const forward = week.isRightToLeft ? -1 : 1;
  const column = (utc(from).getUTCDay() - week.firstDay + 7) % 7;
  const days: Readonly<Record<string, number>> = {
    ArrowLeft: -forward,
    ArrowRight: forward,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -column,
    End: 6 - column,
  };
  if (Object.hasOwn(days, key)) {
    const day = addDays(from, days[key]!);
    return isStorable(day) ? day : undefined;
  }
  if (key !== "PageUp" && key !== "PageDown") {
    return undefined;
  }
  return addMonths(from, (key === "PageUp" ? -1 : 1) * (shiftKey ? 12 : 1));
}
