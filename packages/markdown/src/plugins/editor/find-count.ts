import type { EditorState, Text } from "@codemirror/state";
import {
  matchesIn,
  sameSearch,
  type FindQuery,
  type Match,
} from "../../shared/note-find";

/** Counting stops here, as in Obsidian. */
export const countLimit = 9999;

export interface MatchCount {
  /** How many counted matches start at or before the current one, or 0. */
  current: number;
  total: number;
}

/**
 * The first `countLimit` matches of `query` in `doc`. A step through them asks
 * which one is current without searching the note again.
 */
export interface FoundMatches {
  doc: Text;
  query: FindQuery;
  ranges: readonly Match[];
}

export function findMatches(
  state: EditorState,
  query: FindQuery,
): FoundMatches {
  const ranges = matchesIn(state.doc, query).all(countLimit);
  return { doc: state.doc, query, ranges };
}

/** Whether `found` still holds the matches of `query` in `state`. */
export function stillFound(
  found: FoundMatches | undefined,
  state: EditorState,
  query: FindQuery,
): found is FoundMatches {
  return Boolean(
    found && found.doc === state.doc && sameSearch(found.query, query),
  );
}

/** Where `current` stands among the found matches, by binary search. */
export function matchCount(
  found: FoundMatches,
  current: Match | null,
): MatchCount {
  const { ranges } = found;
  let low = 0;
  let high = current ? ranges.length : 0;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[middle]!.from <= current!.from) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return { current: low, total: ranges.length };
}

/** Text shown beside the find field, as in Obsidian's find bar. */
export function countLabel(query: FindQuery, count: MatchCount): string {
  return query.search ? `${count.current} / ${count.total}` : "";
}
