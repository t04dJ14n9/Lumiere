import { dateTextKind } from "../types";
import { dateLayout, type DateLayout, type Segment } from "./layout";
import type { DateKind, DatePreferences } from "./preferences";
import { storedDate } from "./value";
import { isPmFor, periodWords, plainWord } from "./words";

/** The parts of a pasted date or time, before they are checked. */
interface Pasted {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
  second?: number;
}

const pad = (value = 0) => String(value).padStart(2, "0");

/** The stored form of a real date and time, else undefined. */
function stored(parts: Pasted, kind: DateKind): string | undefined {
  const { year, month, day, hour = 0, minute = 0, second = 0 } = parts;
  const date = storedDate(year, month, day);
  const value = `${date}T${pad(hour)}:${pad(minute)}:${pad(second)}`;
  if (!dateTextKind(value)) {
    return undefined;
  }
  return kind === "date" ? date : value;
}

/** A time written with a zone, as this machine's clock shows that moment. */
function local(parts: Pasted, zone: string): Pasted {
  const [, sign, hours, minutes = "0"] =
    /^([+-])(\d{2}):?(\d{2})?$/.exec(zone) ?? [];
  const offset = sign
    ? (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes))
    : 0;
  const date = new Date(0);
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  date.setUTCHours(
    parts.hour ?? 0,
    (parts.minute ?? 0) - offset,
    parts.second ?? 0,
  );
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
  };
}

const ISO =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;
/** As mail headers write it: `Thu, 02 May 2024 09:07:00 +0000`. */
const EMAIL =
  /^(?:[a-z]{3}, )?(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) (\d{4}) (\d{2}):(\d{2})(?::(\d{2}))? (gmt|utc|ut|[+-]\d{4})$/i;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

const number = (text: string | undefined) =>
  text === undefined ? undefined : Number(text);

function parts(
  [year, month, day]: readonly string[],
  [hour, minute, second]: readonly (string | undefined)[],
): Pasted {
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    ...(hour !== undefined && { hour: Number(hour) }),
    ...(minute !== undefined && { minute: number(minute)! }),
    ...(second !== undefined && { second: number(second)! }),
  };
}

/** A standard form, with or without a zone, or undefined if `text` is neither. */
function standard(text: string): Pasted | "invalid" | undefined {
  const iso = ISO.exec(text);
  if (iso) {
    const [, year, month, day, hour, minute, second, zone] = iso;
    const written = parts([year!, month!, day!], [hour, minute, second]);
    if (!zone) {
      return written;
    }
    return dateTextKind(`${year}-${month}-${day}`)
      ? local(written, zone)
      : "invalid";
  }
  const mail = EMAIL.exec(text);
  if (!mail) {
    return undefined;
  }
  const [, day, name, year, hour, minute, second, zone] = mail;
  const month = String(MONTHS.indexOf(name!.toLowerCase()) + 1);
  return local(
    parts([year!, month, day!], [hour, minute, second]),
    zone!.startsWith("+") || zone!.startsWith("-") ? zone! : "Z",
  );
}

/** Direction marks an Arabic or Hebrew locale writes into a date. */
const MARKS = /[\u200e\u200f\u061c]/g;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The shown form's date: its own separators, days and months of 1-2 digits. */
function shownDate({ parts, dateLength }: DateLayout) {
  const order: Segment[] = [];
  let pattern = "";
  for (const part of parts.slice(0, dateLength)) {
    if ("literal" in part) {
      pattern += escaped(part.literal.replace(MARKS, ""));
    } else {
      order.push(part);
      pattern += part.name === "year" ? "(\\d{4}|\\d{2})" : "(\\d{1,2})";
    }
  }
  return { pattern, order };
}

/** Eight digits with every separator left out, split by the format's order. */
function packed(text: string, order: Segment[]): string[] | undefined {
  if (!/^\d{8}$/.test(text)) {
    return undefined;
  }
  let at = 0;
  return order.map(({ name }) =>
    text.slice(at, (at += name === "year" ? 4 : 2)),
  );
}

/** `69` is 1969 and `68` is 2068, as dates are usually read. */
function fullYear(text: string): number {
  const year = Number(text);
  if (text.length === 4) {
    return year;
  }
  return year + (year < 69 ? 2000 : 1900);
}

// Hindi's parts of the day are written with combining marks.
const WORD = "(\\p{L}[\\p{L}\\p{M}. ]*?)";

/** Hour, minute and second with the field's own separators, a word each side. */
function readTime(text: string, { parts, dateLength }: DateLayout) {
  const time = parts.slice(dateLength + 1);
  const hour = time.findIndex((part) => "name" in part && part.name === "hour");
  const literals = time.map((part) => ("literal" in part ? part.literal : ""));
  // Hour, separator, minute, separator, second.
  const [first, second] = [hour + 1, hour + 3].map((at) => literals[at]!);
  // Words a locale writes around its clock (Bulgarian `ч.`) may be there.
  const bare = literals
    .filter(
      (literal, at) => at !== hour + 1 && at !== hour + 3 && literal.trim(),
    )
    .reduce((rest, word) => rest.replace(word.trim(), ""), text)
    .replace(/\s+/g, " ")
    .trim();
  return new RegExp(
    `^(?:${WORD} ?)?(\\d{1,2})(?:${escaped(first!)}(\\d{2})(?:${escaped(second!)}(\\d{2}))?)?(?: ?${WORD})?$`,
    "u",
  ).exec(bare);
}

/** A time as the field shows it; minutes and seconds may be left off. */
function shownTime(
  text: string,
  layout: DateLayout,
  preferences: DatePreferences,
): Pick<Pasted, "hour" | "minute" | "second"> | undefined {
  const match = readTime(text, layout);
  if (!match) {
    return undefined;
  }
  const [, before, hours, minute, second, after] = match;
  const word = before ?? after;
  if (before && after) {
    return undefined;
  }
  let hour = Number(hours);
  if (word) {
    const named = periodWords(preferences).find(
      (known) => known.text === plainWord(word),
    );
    if (!layout.isTwelveHour || !named || hour > 12) {
      return undefined;
    }
    hour = (hour % 12) + (isPmFor(named.hours, hour) ? 12 : 0);
  }
  return {
    hour,
    ...(minute !== undefined && { minute: Number(minute) }),
    ...(second !== undefined && { second: Number(second) }),
  };
}

function shownDigits(
  text: string,
  layout: DateLayout,
): { date: Pasted; rest: string } | undefined {
  const { pattern, order } = shownDate(layout);
  const whole = packed(text, order);
  const match = whole ? [text, ...whole] : new RegExp(`^${pattern}`).exec(text);
  if (!match) {
    return undefined;
  }
  const date = Object.fromEntries(
    order.map(({ name }, index) => [name, match[index + 1]!]),
  );
  return {
    date: {
      year: fullYear(date.year!),
      month: Number(date.month),
      day: Number(date.day),
    },
    rest: text.slice(match[0]!.length),
  };
}

/** A date as the field shows it, and for a date and time field its time. */
function shown(
  text: string,
  preferences: DatePreferences,
  kind: DateKind,
): Pasted | undefined {
  const layout = dateLayout(preferences, kind === "datetime");
  const read = shownDigits(text, layout);
  if (!read?.rest) {
    return read?.date;
  }
  const joint = layout.parts[layout.dateLength] as
    { literal: string } | undefined;
  const written = joint?.literal.replace(MARKS, "");
  if (written === undefined || !read.rest.startsWith(written)) {
    return undefined;
  }
  const time = shownTime(read.rest.slice(written.length), layout, preferences);
  return time && { ...read.date, ...time };
}

/**
 * The stored value pasted text means: the field's own form, ISO 8601 or a
 * mail header's date. Undefined for anything else.
 */
export function parsePasted(
  text: string,
  preferences: DatePreferences,
  kind: DateKind,
): string | undefined {
  const clean = text.replace(MARKS, "").replace(/\s+/g, " ").trim();
  const value = standard(clean) ?? shown(clean, preferences, kind);
  return value === undefined || value === "invalid"
    ? undefined
    : stored(value, kind);
}
