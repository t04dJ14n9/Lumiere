import type { Range, SearchContext } from "./compare";
import { anyOf, type Found, type Hit } from "./places";
import { shownValue, type ShownValue } from "./property-values";
import type { SearchQuery } from "./query";

export type PropertyTerm = Extract<SearchQuery, { kind: "property" }>;
type Evaluate = (term: SearchQuery, context: SearchContext) => Found;

/** A `[name]` or `[name:value]` term over a note's properties. */
export function findProperties(
  term: PropertyTerm,
  properties: Record<string, unknown>,
  context: SearchContext,
  evaluate: Evaluate,
): Found {
  if (term.value && onlyExcludes(term.value)) {
    return undefined;
  }
  const entries = Object.entries(properties);
  return anyOf(entries, context.collect, ([name, value], order) => {
    const named = evaluate(term.name, {
      ...context,
      allowed: true,
      collect: false,
      mode: "name",
      values: [name],
    });
    if (!named) {
      return undefined;
    }
    const shown = shownValue(value);
    const marks = term.value
      ? valueMarks(shown, context, (where) => evaluate(term.value!, where))
      : [];
    const hit: Hit | undefined = marks && {
      at: "property",
      name,
      order,
      term,
      text: shown.text,
      marks,
    };
    return hit && [hit];
  });
}

/**
 * A value made only of exclusions finds nothing, as in Obsidian, where
 * `-[name:x]` is how to say it.
 */
function onlyExcludes(term: SearchQuery): boolean {
  if (term.kind === "not") {
    return true;
  }
  return "terms" in term && term.terms.every(onlyExcludes);
}

/**
 * Where the value term matches the value as written, or undefined when it
 * does not match. Each item of a list is tested on its own.
 */
function valueMarks(
  shown: ShownValue,
  context: SearchContext,
  evaluate: (context: SearchContext) => Found,
): Range[] | undefined {
  const hits = anyOf(shown.items, context.collect, ({ value, at }) =>
    evaluate({
      ...context,
      allowed: true,
      mode: "property",
      values: [value],
    })?.map((hit): Hit => {
      // An item the row leaves out has nowhere to be marked.
      return hit.at === "value" && at >= 0
        ? { ...hit, from: at + hit.from, to: at + hit.to }
        : { at: "value", index: 0, from: 0, to: 0 };
    }),
  );
  return hits?.flatMap((hit): Range[] =>
    hit.at === "value" && hit.to > hit.from ? [[hit.from, hit.to]] : [],
  );
}
