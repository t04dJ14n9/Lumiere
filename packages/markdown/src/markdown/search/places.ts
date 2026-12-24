/** The places a query matched, and how the places of its terms combine. */
import type { SearchQuery } from "./query";
import type { Range } from "./text-match";

/** A place where a term of the query matched. */
export type Hit =
  /**
   * A stretch of the content, the file's name or its path. An empty one marks
   * a task listed by what it is rather than by any words in it.
   */
  | { at: "text" | "name" | "path"; from: number; to: number }
  /** Within the `index`th value a tag or property term was tested on. */
  | { at: "value"; index: number; from: number; to: number }
  | {
      at: "property";
      name: string;
      /** The property's place in the frontmatter. */
      order: number;
      term: SearchQuery;
      /** The value as written in a row, and the stretches of it that match. */
      text: string;
      marks: Range[];
    };

/** The places of a match, or undefined when there is none. */
export type Found = Hit[] | undefined;

/** Every item must match; the places of all of them. */
export function allOf<T>(items: readonly T[], find: (item: T) => Found): Found {
  const hits: Hit[] = [];
  for (const item of items) {
    const found = find(item);
    if (!found) {
      return undefined;
    }
    for (const hit of found) {
      hits.push(hit);
    }
  }
  return hits;
}

/**
 * One item must match. When only asking, the first that does ends the search;
 * when collecting, the places of every one that does.
 */
export function anyOf<T>(
  items: readonly T[],
  collect: boolean,
  find: (item: T, index: number) => Found,
): Found {
  let hits: Found;
  for (let index = 0; index < items.length; index++) {
    const found = find(items[index]!, index);
    if (!found) {
      continue;
    }
    if (!collect) {
      return found;
    }
    hits ??= [];
    for (const hit of found) {
      hits.push(hit);
    }
  }
  return hits;
}
