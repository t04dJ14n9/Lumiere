import { dateTextKind } from "../types";
import { dateLayout, type Segment, type SegmentName } from "./layout";
import type { DateKind, DatePreferences } from "./preferences";
import { periodWord } from "./words";

/**
 * What a field holds while it is edited: any part may be missing. The hour is
 * the one the field shows (1-12 on a 12-hour clock, where a typed 0 means 12).
 */
export interface DateDraft {
  year?: number;
  month?: number;
  day?: number;
  hour?: number;
  minute?: number;
  second?: number;
  isPm?: boolean;
}

export const NUMBERS = [
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "second",
] as const;
export type NumberName = (typeof NUMBERS)[number];

export function daysIn(year: number, month: number): number {
  const date = new Date(0);
  // `Date.UTC` would read a year below 100 as 1900 and something.
  date.setUTCFullYear(year, month, 0);
  return date.getUTCDate();
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

export function storedDate(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** The hour 0-23. A missing AM or PM counts as AM. */
export function hour24(
  { hour = 0, isPm }: DateDraft,
  isTwelveHour: boolean,
): number {
  return isTwelveHour ? (hour % 12) + (isPm ? 12 : 0) : hour;
}

export function withHour24(
  draft: DateDraft,
  hour: number,
  isTwelveHour: boolean,
): DateDraft {
  return isTwelveHour
    ? { ...draft, hour: hour % 12 || 12, isPm: hour >= 12 }
    : { ...draft, hour };
}

/** A stored value's parts; nothing for text that is not a real date. */
export function draftFromStored(
  text: string,
  kind: DateKind,
  isTwelveHour: boolean,
): DateDraft {
  if (!dateTextKind(text)) {
    return {};
  }
  const [year, month, day, hour = 0, minute = 0, second = 0] = text
    .split(/[-T :]/)
    .map(Number) as [number, number, number, number?, number?, number?];
  const date = { year, month, day };
  return kind === "date"
    ? date
    : withHour24({ ...date, minute, second }, hour, isTwelveHour);
}

/** Every part a saved value needs is there, possible or not. */
export function isComplete(
  draft: DateDraft,
  kind: DateKind,
  hasSeconds: boolean,
): boolean {
  const { year, month, day, hour, minute, second } = draft;
  const time =
    kind === "date" ||
    (hour !== undefined &&
      minute !== undefined &&
      (!hasSeconds || second !== undefined));
  return year !== undefined && month !== undefined && day !== undefined && time;
}

export function isEmptyDraft(draft: DateDraft): boolean {
  return NUMBERS.every((name) => draft[name] === undefined);
}

export function isPossibleDate({ year, month, day }: DateDraft): boolean {
  return (
    year !== undefined &&
    month !== undefined &&
    day !== undefined &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysIn(year, month)
  );
}

/** The stored form of a complete draft, an impossible date brought in range. */
export function storedFromDraft(
  draft: DateDraft,
  kind: DateKind,
  isTwelveHour: boolean,
): string {
  const year = draft.year!;
  const month = Math.min(12, Math.max(1, draft.month!));
  const day = Math.min(daysIn(year, month), Math.max(1, draft.day!));
  const date = storedDate(year, month, day);
  return kind === "date"
    ? date
    : `${date}T${pad(hour24(draft, isTwelveHour))}:${pad(draft.minute!)}:${pad(draft.second ?? 0)}`;
}

const PLACEHOLDERS: Readonly<Record<SegmentName, readonly [string, string]>> = {
  year: ["YYYY", "YYYY"],
  month: ["M", "MM"],
  day: ["D", "DD"],
  hour: ["H", "HH"],
  minute: ["mm", "mm"],
  second: ["ss", "ss"],
  dayPeriod: ["", ""],
};

export function placeholder(
  { name, isPadded }: Segment,
  preferences: DatePreferences,
): string {
  return name === "dayPeriod"
    ? periodWord(preferences.language, 0, false)
    : PLACEHOLDERS[name][isPadded ? 1 : 0];
}

function dayPeriodText(
  draft: DateDraft,
  preferences: DatePreferences,
): string | undefined {
  if (draft.isPm === undefined) {
    return undefined;
  }
  return draft.hour === undefined
    ? periodWord(preferences.language, draft.isPm ? 12 : 0, false)
    : periodWord(preferences.language, hour24(draft, true));
}

/** A filled segment's text, or undefined where it is empty. */
export function segmentText(
  { name, isPadded }: Segment,
  draft: DateDraft,
  preferences: DatePreferences,
): string | undefined {
  if (name === "dayPeriod") {
    return dayPeriodText(draft, preferences);
  }
  const value = draft[name];
  if (value === undefined) {
    return undefined;
  }
  if (name === "year") {
    return pad(value, 4);
  }
  return isPadded ? pad(value) : String(value);
}

/**
 * A stored date or date and time as the reader's settings show it, without
 * seconds. Text that is not one is shown as it is.
 */
export function formatDateValue(
  stored: string,
  preferences: DatePreferences,
): string {
  const kind = dateTextKind(stored);
  if (!kind) {
    return stored;
  }
  const layout = dateLayout(preferences, kind === "datetime");
  const draft = draftFromStored(stored, kind, layout.isTwelveHour);
  return layout.parts
    .map((part) => {
      if ("literal" in part) {
        return part.isBeforeSecond ? "" : part.literal;
      }
      return part.name === "second"
        ? ""
        : segmentText(part, draft, preferences);
    })
    .join("");
}
