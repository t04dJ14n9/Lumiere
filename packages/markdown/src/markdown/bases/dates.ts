import { formatMoment, localFields } from "../moment-format";
import type { DateVal, RuntimeVal } from "./values";

/** A date as a note property writes it, with or without a time. */
const WRITTEN_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
/** `20250131` and `202501311020`, which only `date()` reads. */
const COMPACT_DATE = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2}))?$/;

interface Parts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  ms: number;
  offset?: string | undefined;
}

export function parseDateText(raw: string): DateVal | undefined {
  const match = WRITTEN_DATE.exec(raw);
  if (!match) {
    return undefined;
  }
  return dateOf(partsOf(match), match[4] === undefined);
}

/** As `parseDateText`, and the compact forms. */
export function parseDateInput(raw: string): DateVal | undefined {
  const compact = COMPACT_DATE.exec(raw);
  return compact
    ? dateOf(partsOf(compact), compact[4] === undefined)
    : parseDateText(raw);
}

function partsOf(match: RegExpExecArray): Parts {
  const [, year, month, day, hour, minute, second, fraction, offset] = match;
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour ?? 0),
    minute: Number(minute ?? 0),
    second: Number(second ?? 0),
    ms: Math.trunc(Number(fraction ?? 0) * 1000),
    offset,
  };
}

/** A day past the month's end runs over; a month there is none of is invalid. */
function dateOf(parts: Parts, dateOnly: boolean): DateVal {
  const { year, month, day, hour, minute, second, ms, offset } = parts;
  const isValid =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour <= 24 &&
    minute < 60 &&
    second < 60;
  if (!isValid) {
    return { kind: "date", ms: Number.NaN, dateOnly };
  }
  const local = new Date(2000, 0, 1, hour, minute, second, ms);
  // Not the constructor, which reads years 0 to 99 as 1900 to 1999.
  local.setFullYear(year, month - 1, day);
  if (offset === undefined) {
    return { kind: "date", ms: local.getTime(), dateOnly };
  }
  const minutesEast =
    offset === "Z"
      ? 0
      : Number(`${offset[0]}1`) *
        (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2)));
  const utc = local.getTime() - local.getTimezoneOffset() * 60_000;
  return { kind: "date", ms: utc - minutesEast * 60_000, dateOnly };
}

/** The local day `ms` falls on, as a date without a time. */
export function startOfDay(ms: number): DateVal {
  return {
    kind: "date",
    ms: new Date(ms).setHours(0, 0, 0, 0),
    dateOnly: true,
  };
}

/**
 * The local date and time of `ms` with a Moment.js pattern, its names and
 * weeks those of `language`, else English.
 */
export function formatDate(
  ms: number,
  pattern: string,
  language?: string,
): string {
  const fields = localFields(new Date(ms));
  return formatMoment(
    { ...fields, ...(language !== undefined && { language }) },
    pattern,
  ).text;
}

/** A date as text: `2025-01-31`, or `2025-01-31T10:00:00` with a time. */
export function isoText(date: DateVal): string {
  return formatDate(
    date.ms,
    date.dateOnly ? "YYYY-MM-DD" : "YYYY-MM-DD[T]HH:mm:ss",
  );
}

const FIELDS: Record<string, (date: Date) => number> = {
  year: (date) => date.getFullYear(),
  month: (date) => date.getMonth() + 1,
  day: (date) => date.getDate(),
  hour: (date) => date.getHours(),
  minute: (date) => date.getMinutes(),
  second: (date) => date.getSeconds(),
  millisecond: (date) => date.getMilliseconds(),
  timestamp: (date) => date.getTime(),
};

export function dateField(ms: number, name: string): RuntimeVal | undefined {
  const field = name.toLowerCase();
  return Object.hasOwn(FIELDS, field)
    ? { kind: "number", value: FIELDS[field]!(new Date(ms)) }
    : undefined;
}

/**
 * The time between two dates. Two dates without times are whole days apart,
 * whatever the clocks did between them.
 */
export function elapsedMs(left: DateVal, right: DateVal): number {
  if (!left.dateOnly || !right.dateOnly) {
    return left.ms - right.ms;
  }
  return wallClockMs(left.ms) - wallClockMs(right.ms);
}

/**
 * `ms` moved onto a clock that never changes, keeping the local date and the
 * time since that day began. A day whose midnight the clocks skip begins at
 * 01:00, which is not an hour past its date.
 */
function wallClockMs(ms: number): number {
  const d = new Date(ms);
  const date = [d.getFullYear(), d.getMonth(), d.getDate()] as const;
  return Date.UTC(...date) + (ms - new Date(...date).getTime());
}
