import { splitLinktext } from "../../shared/vault-path";
import { parseDateText, startOfDay } from "./dates";
import { lengthMs, parseDuration } from "./duration";
import type { ResolveLink } from "./link-resolver";
import { wikiLink } from "./property-values";
import { contentText, linkLabel, toText } from "./text";
import { isText, type DateVal, type LinkVal, type RuntimeVal } from "./values";

export interface CompareContext {
  resolveLink: ResolveLink;
  nowMs: number;
}

/** `==`, as Obsidian compares values of different types. */
export function equals(
  a: RuntimeVal,
  b: RuntimeVal,
  ctx: CompareContext,
): boolean {
  if (a.kind === "null" || b.kind === "null") {
    return a.kind === b.kind;
  }
  if (a.kind === "this") {
    return equalsThis(a, b, ctx);
  }
  if (b.kind === "this") {
    return equalsThis(b, a, ctx);
  }
  if (a.kind === "list" || b.kind === "list") {
    return equalsList(a, b, ctx);
  }
  if (a.kind === "date") {
    return equalsDate(a, b);
  }
  if (b.kind === "date") {
    return equalsDate(b, a);
  }
  if (a.kind === "link") {
    return equalsLink(a, b, ctx);
  }
  return b.kind === "link" ? equalsLink(b, a, ctx) : equalsSimple(a, b, ctx);
}

/** A link or a path text naming `this` equals it; a File value never does. */
function equalsThis(
  self: Extract<RuntimeVal, { kind: "this" }>,
  other: RuntimeVal,
  ctx: CompareContext,
): boolean {
  if (other.kind === "this") {
    return other.entry.path === self.entry.path;
  }
  if (other.kind === "link") {
    return ctx.resolveLink(other.target)?.path === self.entry.path;
  }
  return other.kind === "string" && other.value === self.entry.path;
}

/** A list of one item equals that item. */
function equalsList(
  a: RuntimeVal,
  b: RuntimeVal,
  ctx: CompareContext,
): boolean {
  if (a.kind === "list" && b.kind === "list") {
    return (
      a.items.length === b.items.length &&
      a.items.every((item, index) => equals(item, b.items[index]!, ctx))
    );
  }
  const [one, other] = a.kind === "list" ? [a, b] : [b, a];
  return (
    one.kind === "list" &&
    one.items.length === 1 &&
    equals(one.items[0]!, other, ctx)
  );
}

/** A date from a date, or from a text or a link's target that is one. */
export function asDate(val: RuntimeVal): DateVal | undefined {
  if (val.kind === "date") {
    return val;
  }
  return val.kind === "string" || val.kind === "link"
    ? parseDateText(contentText(val))
    : undefined;
}

/** Only the days are compared when either side has no time. */
function equalsDate(date: DateVal, other: RuntimeVal): boolean {
  const second = asDate(other);
  if (!second) {
    return false;
  }
  return date.dateOnly || second.dateOnly
    ? startOfDay(date.ms).ms === startOfDay(second.ms).ms
    : date.ms === second.ms;
}

/** A link's `#…`, which two links may write in different case. */
export const headingPart = (target: string) =>
  splitLinktext(target).subpath.toLowerCase();

/**
 * Links are one when they resolve to one file and part. A plain text is compared with
 * the target exactly; only `[[...]]` text or a file is resolved.
 */
function equalsLink(
  link: LinkVal,
  other: RuntimeVal,
  ctx: CompareContext,
): boolean {
  const file = ctx.resolveLink(link.target);
  if (other.kind === "file") {
    return file?.path === other.entry.path;
  }
  if (other.kind === "link") {
    const second = ctx.resolveLink(other.target);
    if (!file || !second) {
      return link.target === other.target;
    }
    return (
      file.path === second.path &&
      headingPart(link.target) === headingPart(other.target)
    );
  }
  const text = contentText(other);
  if (text.startsWith("[[") && text.endsWith("]]")) {
    return equalsLink(link, wikiLink(text.slice(2, -2)), ctx);
  }
  return isText(other) && link.target === text;
}

/** A number never matches a duration; a text is read as one. */
function equalsDuration(
  duration: Extract<RuntimeVal, { kind: "duration" }>,
  other: RuntimeVal,
  ctx: CompareContext,
): boolean {
  const second =
    other.kind === "duration" ? other : parseDuration(contentText(other));
  return (
    other.kind !== "number" &&
    second !== undefined &&
    lengthMs(duration, ctx.nowMs) === lengthMs(second, ctx.nowMs)
  );
}

/** A file equals itself, and its path as a text. */
function equalsFile(
  file: Extract<RuntimeVal, { kind: "file" }>,
  other: RuntimeVal,
): boolean {
  if (other.kind === "file") {
    return file.entry.path === other.entry.path;
  }
  return isText(other) && contentText(other) === file.entry.path;
}

function equalsSimple(
  a: RuntimeVal,
  b: RuntimeVal,
  ctx: CompareContext,
): boolean {
  if (a.kind === "duration") {
    return equalsDuration(a, b, ctx);
  }
  if (a.kind === "file") {
    return equalsFile(a, b);
  }
  if (b.kind === "duration" || b.kind === "file") {
    // The other way round, for a text: a number never matches either.
    return isText(a) && equalsSimple(b, a, ctx);
  }
  if (isText(a) && isText(b)) {
    return contentText(a) === contentText(b);
  }
  if (isScalar(a) && isScalar(b)) {
    // As JavaScript's `==`: `"" == 0`, `"0" == false`, `1 == "1"`.
    return Number(scalar(a)) === Number(scalar(b));
  }
  return a.kind === b.kind && toText(a) === toText(b);
}

const isScalar = (val: RuntimeVal): boolean =>
  val.kind === "number" || val.kind === "boolean" || isText(val);

const scalar = (val: RuntimeVal): number | string | boolean =>
  val.kind === "number" || val.kind === "boolean"
    ? val.value
    : contentText(val);

/** Whether keys are those a group is kept under, or those it is sought by. */
export type KeyUse = "kept" | "sought";

/**
 * What a value has in common with those that `equals` it: of two equal values,
 * one's "sought" keys meet the other's "kept" keys, so grouping need only
 * compare those that do. Keep it in step with `equals`.
 */
export function matchKeys(
  val: RuntimeVal,
  use: KeyUse,
  ctx: CompareContext,
): string[] {
  switch (val.kind) {
    case "null":
      return ["null"];
    case "list": {
      // A list of one item equals that item; longer ones go item by item.
      const [first] = val.items;
      const keys = first ? matchKeys(first, use, ctx) : ["list"];
      const length = val.items.length;
      return length === 1 ? keys : keys.map((key) => `${length}:${key}`);
    }
    case "date":
      return dateMatchKeys(val, use);
    case "duration":
      return [`length:${lengthMs(val, ctx.nowMs)}`];
    case "file":
    case "this":
      return [`file:${val.entry.path}`, `text:${val.entry.path}`];
    case "number":
    case "boolean":
      return [`number:${Number(val.value)}`];
    default:
      return isText(val)
        ? textMatchKeys(val, use, ctx)
        : [`${val.kind}:${toText(val)}`];
  }
}

/**
 * A date with a time equals one of the same instant, or a plain date of its
 * day, but no other time that day: kept apart, so a day of them is not all
 * compared with each other.
 */
function dateMatchKeys({ ms, dateOnly }: DateVal, use: KeyUse): string[] {
  const day = startOfDay(ms).ms;
  const isKept = use === "kept";
  if (dateOnly) {
    return isKept ? [`day:${day}`] : [`day:${day}`, `timed:${day}`];
  }
  return [`at:${ms}`, `${isKept ? "timed" : "day"}:${day}`];
}

/** A text may also be read as a number, a date, a duration or a link. */
function textMatchKeys(
  val: RuntimeVal,
  use: KeyUse,
  ctx: CompareContext,
): string[] {
  const text = contentText(val);
  const keys = [`text:${text}`];
  const number = Number(text);
  if (!Number.isNaN(number)) {
    keys.push(`number:${number}`);
  }
  const date = asDate(val);
  if (date) {
    keys.push(...dateMatchKeys(date, use));
  }
  const length = parseDuration(text);
  if (length) {
    keys.push(`length:${lengthMs(length, ctx.nowMs)}`);
  }
  const written = /^\[\[([^]*)\]\]$/.exec(text)?.[1];
  const link = written === undefined ? val : wikiLink(written);
  if (link.kind === "link") {
    const file = ctx.resolveLink(link.target);
    keys.push(`text:${link.target}`, ...(file ? [`file:${file.path}`] : []));
  }
  return keys;
}

/**
 * `<`, `>`, `<=`, `>=` of two values that are not empty: the sign of their
 * order, or undefined where neither is before the other.
 */
export function order(
  a: RuntimeVal,
  b: RuntimeVal,
  ctx: CompareContext,
): number | undefined {
  if (a.kind === "date" || b.kind === "date") {
    // A text on the left of a date is not read as one.
    const right = a.kind === "date" ? asDate(b) : undefined;
    return right && a.kind === "date" ? a.ms - right.ms : undefined;
  }
  if (a.kind === "duration" || b.kind === "duration") {
    return orderDurations(a, b, ctx);
  }
  if (a.kind === "number" || b.kind === "number") {
    if (a.kind === "boolean" || b.kind === "boolean") {
      return undefined;
    }
    return Number(scalar(a)) - Number(scalar(b));
  }
  const left = contentText(a);
  const right = contentText(b);
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** A number is milliseconds; a text is a duration only on the right. */
function orderDurations(
  a: RuntimeVal,
  b: RuntimeVal,
  ctx: CompareContext,
): number | undefined {
  const length = (val: RuntimeVal): number | undefined => {
    if (val.kind === "duration") {
      return lengthMs(val, ctx.nowMs);
    }
    return val.kind === "number" ? val.value : undefined;
  };
  const left = length(a);
  const written =
    a.kind === "duration" && isText(b)
      ? parseDuration(contentText(b))
      : undefined;
  const right = written ? lengthMs(written, ctx.nowMs) : length(b);
  return left === undefined || right === undefined ? undefined : left - right;
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

/** Natural order, case and accents ignored: `item2` before `item10`. */
export function compareText(a: string, b: string): number {
  return collator.compare(a, b);
}

/** What a view shows of a value, which is what sorting compares. */
function shownText(val: RuntimeVal): string {
  switch (val.kind) {
    case "link":
      return val.display ? toText(val.display) : linkLabel(val.target);
    case "url":
      return val.display ? toText(val.display) : val.url;
    case "file":
    case "this":
      return val.entry.path;
    case "tag":
      return val.value.slice(1);
    case "list":
      return val.items.map(shownText).join(" ");
    default:
      return toText(val);
  }
}

/** Numbers, dates and durations by value; anything else by its shown text. */
export function sortOrder(a: RuntimeVal, b: RuntimeVal): number {
  const left = sortNumber(a);
  const right = sortNumber(b);
  if (left !== undefined && right !== undefined) {
    return left === right ? 0 : left - right;
  }
  return compareText(shownText(a), shownText(b));
}

function sortNumber(val: RuntimeVal): number | undefined {
  if (val.kind === "number") {
    return val.value;
  }
  if (val.kind === "date") {
    return val.ms;
  }
  // A month at its average length, so sorting does not depend on the day.
  return val.kind === "duration"
    ? (val.months * (146_097 / 4800) + val.days) * 86_400_000 + val.ms
    : undefined;
}

/** Empty, or a date that cannot be and so shows nothing. */
const hasNothing = (val: RuntimeVal) =>
  val.kind === "null" || (val.kind === "date" && Number.isNaN(val.ms));

/**
 * The order of two rows' values: empty ones last whatever the direction,
 * except beside a checkbox, where empty counts as unchecked.
 */
export function compareCells(
  a: RuntimeVal,
  b: RuntimeVal,
  direction: "ASC" | "DESC",
): number {
  const isEmptyA = hasNothing(a);
  const isEmptyB = hasNothing(b);
  const sign = direction === "DESC" ? -1 : 1;
  if (isEmptyA || isEmptyB) {
    if (a.kind === "boolean" || b.kind === "boolean") {
      const unchecked: RuntimeVal = { kind: "boolean", value: false };
      return (
        sign * sortOrder(isEmptyA ? unchecked : a, isEmptyB ? unchecked : b)
      );
    }
    return Number(isEmptyA) - Number(isEmptyB);
  }
  return sign * sortOrder(a, b);
}

/** Groups' order: the one without a value is last, beside checkboxes too. */
export function compareGroupKeys(
  a: RuntimeVal,
  b: RuntimeVal,
  direction: "ASC" | "DESC",
): number {
  return hasNothing(a) || hasNothing(b)
    ? Number(hasNothing(a)) - Number(hasNothing(b))
    : compareCells(a, b, direction);
}
