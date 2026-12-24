import { tagMatches } from "../tags/grammar";
import type { SearchQuery } from "./query";
import type { Region } from "./structure";
import {
  comparable,
  indexOfPhrase,
  writtenRanges,
  type Range,
} from "./text-match";

export type { Range };

/** A stretch of the searched content, and where it starts there. */
export interface Span {
  from: number;
  text: string;
}

export interface SearchContext {
  text(): Span;
  sensitive: boolean;
  allowed: boolean;
  /** Also find where each term matched, not only whether it did. */
  collect: boolean;
  mode?: "tag" | "property" | "name";
  values?: unknown[];
  /**
   * The file's name, which a plain term also matches outside any operator,
   * as in Obsidian (`Alice` finds `people/Alice.md`; a folder is not matched).
   */
  fileName?: string;
  /**
   * `text` is the file's name or path, where a quoted phrase is any substring.
   */
  target?: "name" | "path";
  /** `text` is one card of a canvas. */
  isCard?: boolean;
  /**
   * Inside a `section:`: the sections under its heading, all that another
   * `section:` looks in, and the stretch whose offsets they are.
   */
  subsections?: { of: Span; regions: Region[] };
}
type ValueQuery = Extract<SearchQuery, { kind: "text" | "regex" }>;

/** Regex compilation is shared across documents. */
export class SearchComparison {
  private readonly expressions = new WeakMap<
    SearchQuery,
    Map<string, RegExp>
  >();

  /**
   * Where `term` matches `value`, or undefined when it does not. The places
   * are empty when `context.collect` is off, or nothing in the value is to be
   * marked.
   */
  find(
    term: ValueQuery,
    value: unknown,
    context: SearchContext,
  ): Range[] | undefined {
    if (value !== null && typeof value === "object") {
      return undefined;
    }
    const candidate = scalarText(value, context);
    if (term.kind === "regex") {
      return this.findExpression(term, candidate, context);
    }
    if (context.mode === "property") {
      const comparison = compareProperty(term, value);
      if (comparison !== undefined) {
        return comparison ? [[0, candidate.length]] : undefined;
      }
    }
    if (context.mode === "tag") {
      return tagMatches(candidate, term.value.replace(/^#/, ""))
        ? []
        : undefined;
    }
    return findText(term, candidate, context);
  }

  /** As in Obsidian, a match of no characters is none at all. */
  private findExpression(
    term: Extract<SearchQuery, { kind: "regex" }>,
    candidate: string,
    context: SearchContext,
  ): Range[] | undefined {
    const expression = this.expression(term, context.sensitive);
    // Quicker than `matchAll` for the candidate that does not match.
    if (!expression.test(candidate)) {
      return undefined;
    }
    const ranges: Range[] = [];
    const all = new RegExp(expression, `${expression.flags}g`);
    for (const { 0: found, index } of candidate.matchAll(all)) {
      if (!found) {
        continue;
      }
      if (!context.collect) {
        return [];
      }
      ranges.push([index, index + found.length]);
    }
    return ranges.length > 0 ? ranges : undefined;
  }

  private expression(
    term: Extract<SearchQuery, { kind: "regex" }>,
    sensitive: boolean,
  ): RegExp {
    // `^` and `$` are a line's ends, as in Obsidian.
    const flags = [...new Set(`${term.flags}m${sensitive ? "" : "i"}`)].join(
      "",
    );
    let cache = this.expressions.get(term);
    if (!cache) {
      cache = new Map();
      this.expressions.set(term, cache);
    }
    let expression = cache.get(flags);
    if (!expression) {
      expression = new RegExp(term.value, flags);
      cache.set(flags, expression);
    }
    return expression;
  }
}

/**
 * A word or phrase anywhere in `candidate`, every time it occurs. A quoted
 * property name is the exception: it must be the whole name.
 */
function findText(
  term: Extract<SearchQuery, { kind: "text" }>,
  candidate: string,
  context: SearchContext,
): Range[] | undefined {
  const hay = comparable(candidate, context.sensitive);
  const wanted = comparable(term.value, context.sensitive);
  if (context.mode === "name" && term.quoted) {
    return hay === wanted ? [] : undefined;
  }
  const next = (from: number) =>
    term.quoted && !context.target
      ? indexOfPhrase(hay, wanted, from)
      : hay.indexOf(wanted, from);
  let at = next(0);
  if (at < 0) {
    return undefined;
  }
  const ranges: Range[] = [];
  while (context.collect && wanted && at >= 0) {
    ranges.push([at, at + wanted.length]);
    at = next(at + wanted.length);
  }
  return ranges.length ? writtenRanges(candidate, ranges) : ranges;
}

/**
 * The property values Obsidian reads as more than text: `EMPTY`, `TRUE`,
 * `FALSE` and comparisons, and `""`, which finds nothing. Undefined for any
 * other term.
 */
function compareProperty(
  term: Extract<SearchQuery, { kind: "text" }>,
  value: unknown,
): boolean | undefined {
  if (term.value === "") {
    return false;
  }
  if (term.quoted) {
    return undefined;
  }
  if (term.value === "EMPTY") {
    return value === null;
  }
  if (term.value === "TRUE" || term.value === "FALSE") {
    return value === (term.value === "TRUE");
  }
  const comparison = /^(<=|>=|<|>|=)(.+)$/.exec(term.value);
  if (!comparison) {
    return undefined;
  }
  const [, operator, operand] = comparison;
  const isNumber = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(
    operand!,
  );
  if (typeof value === "number" && isNumber) {
    return holds(operator!, value, Number(operand));
  }
  // Text, dates among it, compares character by character.
  if (typeof value === "string" && (operator === "<" || operator === ">")) {
    return holds(
      operator,
      comparable(value, false),
      comparable(operand!, false),
    );
  }
  return false;
}

function holds<T extends number | string>(
  operator: string,
  left: T,
  right: T,
): boolean {
  switch (operator) {
    case "<":
      return left < right;
    case ">":
      return left > right;
    case "<=":
      return left <= right;
    case ">=":
      return left >= right;
    default:
      return left === right;
  }
}

/** A value as text. An empty property reads as the word `null`. */
function scalarText(value: unknown, context: SearchContext): string {
  if (value === null && context.mode === "property") {
    return "null";
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}
