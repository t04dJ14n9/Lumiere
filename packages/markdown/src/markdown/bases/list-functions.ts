import type { Budget } from "./budget";
import {
  asDate,
  compareText,
  equals,
  headingPart,
  type CompareContext,
} from "./compare";
import { functionTable, type BaseFunction } from "./functions";
import { largest, median, smallest, stddev, sum } from "./stats";
import { contentText, toText } from "./text";
import {
  NULL_VAL,
  bool,
  list,
  num,
  str,
  type DateVal,
  type RuntimeVal,
} from "./values";

type ListVal = Extract<RuntimeVal, { kind: "list" }>;

const clean = (tag: string) => tag.replace(/^#/, "").toLowerCase();

/** Whether `tag` is `wanted` or nested under it; `#` and case do not count. */
export function tagMatches(tag: string, wanted: string): boolean {
  const name = clean(tag);
  const target = clean(wanted.trim());
  return target !== "" && (name === target || name.startsWith(`${target}/`));
}

function contains(
  of: ListVal,
  needle: RuntimeVal,
  ctx: CompareContext,
): boolean {
  if (of.tags) {
    return of.items.some((item) =>
      tagMatches(contentText(item), contentText(needle)),
    );
  }
  return of.items.some((item) => equals(item, needle, ctx));
}

/** One list argument means its items. */
const needles = (args: RuntimeVal[]): RuntimeVal[] =>
  args.length === 1 && args[0]!.kind === "list" ? args[0]!.items : args;

export function flatten(items: RuntimeVal[], budget: Budget): RuntimeVal[] {
  const flat: RuntimeVal[] = [];
  const add = (from: RuntimeVal[]) => {
    for (const item of from) {
      // Counted one by one: a list may hold another many times over.
      budget.spend();
      if (item.kind === "list") {
        add(item.items);
      } else {
        flat.push(item);
      }
    }
  };
  add(items);
  budget.allow(flat.length);
  return flat;
}

/** What makes two items one: their type and value, a link's file. */
export function uniqueKey(item: RuntimeVal, ctx: CompareContext): string {
  if (item.kind === "link") {
    const file = ctx.resolveLink(item.target);
    return file
      ? `link:${file.path}${headingPart(item.target)}`
      : `link:${item.target}`;
  }
  return `${item.kind}:${toText(item)}`;
}

/**
 * Each item once, in the order first seen, except that whole numbers come
 * first and in order, as they do among a JavaScript object's keys.
 */
export function unique(items: RuntimeVal[], ctx: CompareContext): RuntimeVal[] {
  const seen = new Map<string, RuntimeVal>();
  for (const item of items) {
    const key = uniqueKey(item, ctx);
    if (!seen.has(key)) {
      seen.set(key, item);
    }
  }
  const isIndex = (item: RuntimeVal) => /^(?:0|[1-9]\d*)$/.test(toText(item));
  const kept = [...seen.values()];
  return [
    ...kept
      .filter(isIndex)
      .sort((a, b) => Number(toText(a)) - Number(toText(b))),
    ...kept.filter((item) => !isIndex(item)),
  ];
}

function sortItems(a: RuntimeVal, b: RuntimeVal): number {
  return a.kind === "number" && b.kind === "number"
    ? a.value - b.value
    : compareText(toText(a), toText(b));
}

const numbers = (items: RuntimeVal[]): number[] =>
  items.flatMap((item) => (item.kind === "number" ? [item.value] : []));

export const dates = (items: RuntimeVal[]): DateVal[] =>
  items.flatMap((item) => {
    const date = asDate(item);
    return date && !Number.isNaN(date.ms) ? [date] : [];
  });

/** The earliest or latest date among `items`, as a date with a time. */
export function extremeDate(items: RuntimeVal[], latest: boolean): RuntimeVal {
  const times = dates(items).map((date) => date.ms);
  if (times.length === 0) {
    return NULL_VAL;
  }
  const ms = times.reduce((a, b) => (latest === b > a ? b : a));
  return { kind: "date", ms, dateOnly: false };
}

const statistic = (
  of: (values: number[]) => number,
): BaseFunction<ListVal> => ({
  run: (receiver) => {
    const values = numbers(receiver.items);
    return values.length === 0 ? NULL_VAL : num(of(values));
  },
});

export const LIST_FUNCTIONS = functionTable<ListVal>({
  contains: {
    params: [["value", "any"]],
    run: (of, [value], ctx) => bool(contains(of, value!, ctx)),
  },
  containsAll: {
    rest: ["values", "any"],
    run: (of, args, ctx) =>
      bool(needles(args).every((needle) => contains(of, needle, ctx))),
  },
  containsAny: {
    rest: ["values", "any"],
    run: (of, args, ctx) =>
      bool(needles(args).some((needle) => contains(of, needle, ctx))),
  },
  isEmpty: { run: (of) => bool(of.items.length === 0) },
  join: {
    params: [["separator", "string"]],
    run: (of, [separator], ctx) => {
      const between = contentText(separator!);
      const parts = of.items.map(toText);
      ctx.budget.allow(
        parts.reduce(
          (length, part) => length + part.length + between.length,
          0,
        ),
      );
      return str(parts.join(between));
    },
  },
  reverse: { run: (of) => list([...of.items].reverse()) },
  sort: { run: (of) => list([...of.items].sort(sortItems)) },
  flat: { run: (of, _args, ctx) => list(flatten(of.items, ctx.budget)) },
  slice: {
    params: [
      ["start", "number"],
      ["end", "number"],
    ],
    required: 1,
    run: (of, [start, end]) =>
      list(
        of.items.slice(
          start?.kind === "number" ? start.value : undefined,
          end?.kind === "number" ? end.value : undefined,
        ),
      ),
  },
  unique: { run: (of, _args, ctx) => list(unique(of.items, ctx)) },
  sum: statistic(sum),
  // The numbers' sum over the whole length, as Obsidian takes a list's mean.
  mean: {
    run: (of) => {
      const values = numbers(of.items);
      return values.length === 0
        ? NULL_VAL
        : num(sum(values) / of.items.length);
    },
  },
  median: statistic(median),
  min: statistic(smallest),
  max: statistic(largest),
  stddev: statistic(stddev),
  earliest: { run: (of) => extremeDate(of.items, false) },
  latest: { run: (of) => extremeDate(of.items, true) },
});
