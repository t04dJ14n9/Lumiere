import { clampDepth } from "./depth";

/**
 * The Local graph pane's Filters, as Obsidian's local graph names them.
 * Defaults are Obsidian's as recalled from 1.15 (PARITY.md, unverified).
 */
export interface LocalGraphOptions {
  depth: number;
  /** Follow links into a note (its backlinks). */
  incoming: boolean;
  /** Follow a note's own links. */
  outgoing: boolean;
  /** Also draw links between notes the search reached, not only the ones it followed. */
  neighbors: boolean;
  search: string;
  tags: boolean;
  attachments: boolean;
  /** Hide links to notes that do not exist yet. */
  existingOnly: boolean;
  orphans: boolean;
}

export const MAX_SEARCH_LENGTH = 200;

export function defaultLocalOptions(depth: number): LocalGraphOptions {
  return {
    depth: clampDepth(depth),
    incoming: true,
    outgoing: true,
    neighbors: false,
    search: "",
    tags: false,
    attachments: false,
    existingOnly: false,
    orphans: true,
  };
}

/** Options a page saved or sent, in range; anything unexpected takes the default. */
export function readLocalOptions(
  value: unknown,
  fallback: LocalGraphOptions,
): LocalGraphOptions {
  if (typeof value !== "object" || value === null) {
    return fallback;
  }
  const record = value as Record<string, unknown>;
  const flag = (key: keyof LocalGraphOptions) => {
    const given = record[key];
    return typeof given === "boolean" ? given : (fallback[key] as boolean);
  };
  return {
    depth: "depth" in record ? clampDepth(record.depth) : fallback.depth,
    incoming: flag("incoming"),
    outgoing: flag("outgoing"),
    neighbors: flag("neighbors"),
    search:
      typeof record.search === "string"
        ? record.search.slice(0, MAX_SEARCH_LENGTH)
        : fallback.search,
    tags: flag("tags"),
    attachments: flag("attachments"),
    existingOnly: flag("existingOnly"),
    orphans: flag("orphans"),
  };
}
