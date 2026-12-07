import { frontmatter } from "./frontmatter";
import {
  propertyChanges,
  type PropertyChange,
  type PropertyEdit,
} from "./edits";

/**
 * The note's text after `operation`, or undefined when its frontmatter no
 * longer reads `expected` or the edit cannot apply. A display-only order
 * (`displayed`, the rows as the sheet shows them) is written together with
 * the edit, as the inline sheet's `propertyTransaction` does, but on plain
 * strings, so a page without CodeMirror can compute it.
 */
export function propertyEditedText(options: {
  source: string;
  expected: string;
  operation: PropertyEdit;
  displayed: readonly string[];
}): string | undefined {
  const { source, expected, operation, displayed } = options;
  if (!sameHeader(frontmatter(source)?.raw ?? "", expected)) {
    return undefined;
  }
  const changes = propertyChanges(source, operation);
  if (!changes) {
    return undefined;
  }
  const next = applyPropertyChanges(source, changes);
  const stored = Object.keys(frontmatter(source)?.values ?? {});
  if (
    operation.type === "order" ||
    displayed.length !== stored.length ||
    !displayed.some((key, index) => key !== stored[index])
  ) {
    return next;
  }
  const keys = orderedKeys(
    displayed,
    Object.keys(frontmatter(next)?.values ?? {}),
    operation,
  );
  const reorder = propertyChanges(next, { type: "order", keys });
  return reorder && applyPropertyChanges(next, reorder);
}

/** Whether two frontmatter blocks are the same, ignoring a final line break. */
export function sameHeader(a: string, b: string): boolean {
  return a.replace(/\r?\n$/, "") === b.replace(/\r?\n$/, "");
}

/** Changes that all refer to `source`'s offsets and do not overlap. */
export function applyPropertyChanges(
  source: string,
  changes: readonly PropertyChange[],
): string {
  return [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, change) =>
        text.slice(0, change.from) + change.insert + text.slice(change.to),
      source,
    );
}

/** The displayed order, with a renamed key under its new name and new keys last. */
export function orderedKeys(
  displayed: readonly string[],
  remainingKeys: readonly string[],
  operation: PropertyEdit,
): string[] {
  const remaining = new Set(remainingKeys);
  const order: string[] = [];
  for (const key of displayed) {
    const name =
      operation.type === "rename" && key === operation.key
        ? operation.name
        : key;
    if (remaining.delete(name)) {
      order.push(name);
    }
  }
  return [...order, ...remaining];
}

/**
 * One replacement that turns `before` into `after`: the span between their
 * common prefix and common suffix, so an edit of the frontmatter replaces
 * only what changed and the body keeps its positions.
 */
export function textReplacement(
  before: string,
  after: string,
): PropertyChange | undefined {
  if (before === after) {
    return undefined;
  }
  let start = 0;
  const shorter = Math.min(before.length, after.length);
  while (start < shorter && before[start] === after[start]) {
    start++;
  }
  let end = 0;
  while (
    end < shorter - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return {
    from: start,
    to: before.length - end,
    insert: after.slice(start, after.length - end),
  };
}
