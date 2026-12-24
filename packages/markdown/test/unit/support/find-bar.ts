import { StateEffect, type EditorState } from "@codemirror/state";
import {
  matchesIn,
  noteFind,
  setFindMatch,
  setFindOpen,
  setFindQuery,
} from "../../../src/shared/note-find";

/**
 * The state after opening the find bar, typing `search`, and stepping to the
 * first match at or after the selection.
 */
export function withFindBar(state: EditorState, search: string): EditorState {
  const query = { search, replace: "", caseSensitive: false };
  const opened = state.update({
    effects: [
      StateEffect.appendConfig.of(noteFind),
      setFindOpen.of(true),
      setFindQuery.of(query),
    ],
  }).state;
  const match = matchesIn(state.doc, query).next(state.selection.main.from);
  return match
    ? opened.update({ effects: setFindMatch.of(match) }).state
    : opened;
}
