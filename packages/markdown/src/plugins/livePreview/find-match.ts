import type { EditorState } from "@codemirror/state";
import {
  currentFindMatch,
  findAllMatches,
  type Match,
} from "../../shared/note-find";

const touches = (match: Match | undefined, from: number, to: number) =>
  match !== undefined && match.from <= to && match.to >= from;

/**
 * Whether a match the find bar highlights touches `from`–`to`, ends included.
 * Obsidian reveals the source under its search highlight. A renderer that
 * reveals a selection gets the match with it (`revealed`, `revealRanges`);
 * the ones that keep rendering under a selection, or without the editor's
 * focus (footnote references, display math), ask this as well.
 */
export function findMatchTouches(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  // Find all can leave tens of thousands, asked about for every element: they
  // are in order and apart, so only the first ending at or after `from` counts.
  const all = findAllMatches(state);
  let low = 0;
  let high = all.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (all[middle]!.to < from) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return (
    touches(all[low], from, to) ||
    touches(currentFindMatch(state) ?? undefined, from, to)
  );
}
