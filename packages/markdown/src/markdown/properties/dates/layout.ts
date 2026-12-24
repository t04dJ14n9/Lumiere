import type { DatePreferences } from "./preferences";

export type SegmentName =
  "year" | "month" | "day" | "hour" | "minute" | "second" | "dayPeriod";

export interface Segment {
  name: SegmentName;
  /** Written with a leading zero. */
  isPadded: boolean;
}

export interface Literal {
  literal: string;
  /** The separator before the seconds, shown only with them. */
  isBeforeSecond?: boolean;
}

export type LayoutPart = Segment | Literal;

/** The order, separators and padding of a date (and time) field. */
export interface DateLayout {
  parts: readonly LayoutPart[];
  /** How many of the parts are the date's; what joins the time follows. */
  dateLength: number;
  isTwelveHour: boolean;
  /** A right-to-left system locale mirrors the field. */
  isRightToLeft: boolean;
}

/** 2 May 2024, 09:07:05: one-digit parts show whether the locale pads them. */
const SAMPLE = new Date(Date.UTC(2024, 4, 2, 9, 7, 5));

function intlParts(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: "UTC",
    ...options,
  }).formatToParts(SAMPLE);
}

function layoutPart(part: Intl.DateTimeFormatPart): LayoutPart {
  if (part.type === "literal") {
    return { literal: part.value.replace(/\s/g, " ") };
  }
  const name = part.type as SegmentName;
  // Minutes and seconds always take two digits; Yoruba's `9:7` would not paste.
  const isTwoDigits = name === "minute" || name === "second";
  return {
    name,
    isPadded: isTwoDigits || (name !== "year" && part.value.length > 1),
  };
}

const TOKENS: Readonly<Record<string, Segment>> = {
  YYYY: { name: "year", isPadded: false },
  MM: { name: "month", isPadded: true },
  M: { name: "month", isPadded: false },
  DD: { name: "day", isPadded: true },
  D: { name: "day", isPadded: false },
};

function dateParts({ dateFormat, locale }: DatePreferences): LayoutPart[] {
  if (dateFormat === "default") {
    return intlParts(locale, { dateStyle: "short" }).map(layoutPart);
  }
  return dateFormat
    .match(/YYYY|MM|M|DD|D|./g)!
    .map((token) => TOKENS[token] ?? { literal: token });
}

/**
 * The clock as the locale writes it, with the seconds put in after the minute:
 * the locale's own style with seconds does not always pad the hour alike.
 */
function timeParts({ use24HourTime, locale }: DatePreferences): LayoutPart[] {
  const hourCycle = { default: undefined, on: "h23", off: "h12" } as const;
  const cycle = hourCycle[use24HourTime];
  const styled = (timeStyle: "short" | "medium") =>
    intlParts(locale, {
      timeStyle,
      ...(cycle && { hourCycle: cycle }),
    }).map(layoutPart);
  const isNamed = (name: SegmentName) => (part: LayoutPart) =>
    "name" in part && part.name === name;
  const withSeconds = styled("medium");
  const second = withSeconds.findIndex(isNamed("second"));
  const parts = styled("short");
  parts.splice(
    parts.findIndex(isNamed("minute")) + 1,
    0,
    { ...(withSeconds[second - 1] as Literal), isBeforeSecond: true },
    withSeconds[second]!,
  );
  return parts;
}

/** What joins the date to the time: a space, or what the locale writes. */
function joint(
  preferences: DatePreferences,
  date: readonly LayoutPart[],
): Literal {
  if (preferences.dateFormat !== "default") {
    return { literal: " " };
  }
  const parts = intlParts(preferences.locale, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const isDate = (part: Intl.DateTimeFormatPart) =>
    part.type === "year" || part.type === "month" || part.type === "day";
  const last = parts.map(isDate).lastIndexOf(true);
  const next = parts.findIndex(
    (part, index) => index > last && part.type !== "literal",
  );
  const between = parts
    .slice(last + 1, next)
    .map((part) => part.value)
    .join("");
  // What the date itself ends with is written already.
  const tail = date.at(-1)!;
  const written = "literal" in tail ? tail.literal : "";
  // A locale that writes the time first (Vietnamese) has nothing there.
  const literal = between.slice(written.trimEnd().length) || " ";
  return { literal: literal.replace(/\s/g, " ") };
}

/** Whether a locale or a language is written right to left. */
export function isRightToLeft(locale: string): boolean {
  type TextInfo = { direction?: string };
  const info = new Intl.Locale(locale) as Intl.Locale & {
    textInfo?: TextInfo;
    getTextInfo?(): TextInfo;
  };
  return (info.getTextInfo?.() ?? info.textInfo)?.direction === "rtl";
}

const layouts = new Map<string, DateLayout>();

/** Made once for each setting: a sheet of many dates asks for it often. */
export function dateLayout(
  preferences: DatePreferences,
  hasTime: boolean,
): DateLayout {
  const { dateFormat, use24HourTime, locale } = preferences;
  const key = `${dateFormat}|${use24HourTime}|${locale}|${hasTime}`;
  let layout = layouts.get(key);
  if (!layout) {
    const date = dateParts(preferences);
    const parts = hasTime
      ? [...date, joint(preferences, date), ...timeParts(preferences)]
      : date;
    layout = {
      parts,
      dateLength: date.length,
      isTwelveHour: parts.some(
        (part) => "name" in part && part.name === "dayPeriod",
      ),
      isRightToLeft: isRightToLeft(locale),
    };
    layouts.set(key, layout);
  }
  return layout;
}
