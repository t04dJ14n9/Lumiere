import { t } from "@workshop/l10n";
import { uniqueKey, extremeDate, dates } from "./list-functions";
import { equals } from "./compare";
import type { EvalContext } from "./context";
import { isoText } from "./dates";
import { durationWords, duration } from "./duration";
import { evalSource } from "./runtime";
import { largest, median, smallest, stddev, sum } from "./stats";
import { toText } from "./text";
import { bool, list, type RuntimeVal } from "./values";

type Summary = (values: RuntimeVal[], ctx: EvalContext) => string | undefined;

const rounded = (value: number) => String(Math.round(value * 100) / 100);

const numbers = (values: RuntimeVal[]) =>
  values.flatMap((v) => (v.kind === "number" ? [v.value] : []));

/** A figure over the numbers among the values; none without any. */
const figure =
  (
    of: (values: number[]) => number,
    write: (value: number) => string = String,
  ): Summary =>
  (values) => {
    const found = numbers(values);
    return found.length === 0 ? undefined : write(of(found));
  };

const count =
  (keep: (value: RuntimeVal, ctx: EvalContext) => boolean): Summary =>
  (values, ctx) =>
    String(values.filter((value) => keep(value, ctx)).length);

const extreme =
  (latest: boolean): Summary =>
  (values) => {
    const found = extremeDate(values, latest);
    return found.kind === "date" ? isoText(found) : undefined;
  };

function dateRange(values: RuntimeVal[]): string | undefined {
  const times = dates(values).map((date) => date.ms);
  if (times.length === 0) {
    return undefined;
  }
  return durationWords(duration({ ms: largest(times) - smallest(times) }));
}

type Values = "number" | "date" | "boolean" | "any";

/** The built-ins, by the type of value each needs. */
const SUMMARIES: Record<Values, Record<string, Summary>> = {
  number: {
    // Over every row, the empty ones among them, as Obsidian counts.
    average: (values) => {
      const found = numbers(values);
      return found.length === 0
        ? undefined
        : rounded(sum(found) / values.length);
    },
    max: figure(largest),
    median: figure(median),
    min: figure(smallest),
    range: figure((found) => largest(found) - smallest(found)),
    stddev: figure(stddev, rounded),
    sum: figure(sum, rounded),
  },
  date: {
    earliest: extreme(false),
    latest: extreme(true),
    range: dateRange,
  },
  boolean: {
    checked: count((value, ctx) => equals(value, bool(true), ctx)),
    unchecked: count((value, ctx) => equals(value, bool(false), ctx)),
  },
  any: {
    empty: count((value) => value.kind === "null"),
    filled: count((value) => value.kind !== "null"),
    unique: (values, ctx) =>
      String(new Set(values.map((value) => uniqueKey(value, ctx))).size),
  },
};

/** The first value that is not empty says which built-ins apply. */
function builtIn(name: string, values: RuntimeVal[]): Summary | undefined {
  const first = values.find((value) => value.kind !== "null");
  if (!first) {
    return undefined;
  }
  const lower = name.trim().toLowerCase();
  const kind =
    first.kind === "number" || first.kind === "date" || first.kind === "boolean"
      ? first.kind
      : "any";
  const table = Object.hasOwn(SUMMARIES[kind], lower)
    ? SUMMARIES[kind]
    : SUMMARIES.any;
  return Object.hasOwn(table, lower) ? table[lower] : undefined;
}

/** A summary formula of the base's own, in which only `values` means anything. */
function custom(source: string, values: RuntimeVal[], ctx: EvalContext) {
  ctx.budget.begin();
  const rowless = { ...ctx };
  delete rowless.entry;
  const result = evalSource(source, {
    ...rowless,
    locals: new Map([["values", list(values)]]),
  });
  if (result.kind === "null" || (result.kind === "error" && result.syntax)) {
    return undefined;
  }
  return toText(result);
}

export interface SummaryRequest {
  name: string;
  values: RuntimeVal[];
  /** The base's own summary formulas, which replace built-ins of one name. */
  formulas: Record<string, string>;
}

/** A summary's result as plain text, not as a cell draws it. */
export function summarize(
  { name, values, formulas }: SummaryRequest,
  ctx: EvalContext,
): string {
  const result = Object.hasOwn(formulas, name)
    ? custom(formulas[name]!, values, ctx)
    : builtIn(name, values)?.(values, ctx);
  return result ?? t("Empty");
}
