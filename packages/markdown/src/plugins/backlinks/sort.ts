import { stemOf } from "../../shared/vault-path";
import { NAME_ORDER } from "../../shared/name-order";

/** Obsidian BacklinkView.sortOrder values we can honour (vault index has mtime, not ctime). */
export const SORT_ORDERS = [
  "alphabetical",
  "alphabeticalReverse",
  "byModifiedTime",
  "byModifiedTimeReverse",
] as const;
export type BacklinkSortOrder = (typeof SORT_ORDERS)[number];

export function parseSortOrder(value: unknown): BacklinkSortOrder {
  return SORT_ORDERS.includes(value as BacklinkSortOrder)
    ? (value as BacklinkSortOrder)
    : "alphabetical";
}

/** Obsidian backlinks sortOrder (file name / modified time). */
export function sortBacklinkPaths(
  paths: readonly string[],
  order: BacklinkSortOrder = "alphabetical",
  mtimeOf: (path: string) => number = () => 0,
): string[] {
  const byName = (a: string, b: string) =>
    NAME_ORDER.compare(stemOf(a), stemOf(b)) || a.localeCompare(b);
  switch (order) {
    case "alphabetical":
      return [...paths].sort(byName);
    case "alphabeticalReverse":
      return [...paths].sort((a, b) => byName(b, a));
    case "byModifiedTime":
      // Obsidian labelSortNewToOld: newer mtime first, then name.
      return [...paths].sort((a, b) => mtimeOf(b) - mtimeOf(a) || byName(a, b));
    case "byModifiedTimeReverse":
      return [...paths].sort((a, b) => mtimeOf(a) - mtimeOf(b) || byName(a, b));
  }
}
