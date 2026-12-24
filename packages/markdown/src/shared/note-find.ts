/**
 * The find bar of one note as editor state: what is typed, the match it
 * stands on, those Find all highlights, and the matching of that query in the
 * note (`find-text.ts`). The editor's bar writes it; Live Preview reads the
 * highlighted matches to show the source under them. A match is not the selection:
 * with the bar open the selection stays where the reader left it.
 */

import { EditorSelection, StateEffect, StateField } from "@codemirror/state";
import type {
  ChangeDesc,
  EditorState,
  SelectionRange,
  Text,
  Transaction,
} from "@codemirror/state";
import {
  composedIn,
  FoldedNote,
  KANA_AND_HANGUL,
  type FoldOptions,
  type Match,
} from "./find-text";

export type { Match } from "./find-text";

export interface FindQuery {
  search: string;
  replace: string;
  caseSensitive: boolean;
}

export interface NoteFind {
  /**
   * The search text is kept when the bar closes, so that F3 repeats it, and
   * emptied when the bar opens, as its field is.
   */
  query: FindQuery;
  isOpen: boolean;
  /**
   * The match the last step of Find stood on, and where the next step goes on
   * from, wherever the reader is by then.
   */
  current: Match | null;
  /**
   * The reader has not moved the selection since that step: they are at the
   * match, as far as a jump's history goes.
   */
  isAtCurrent: boolean;
  /** Find all: every match, highlighted until the next step. */
  all: readonly Match[];
  /** Matches are highlighted: not after a click in the note, until a step. */
  isMarked: boolean;
}

export const setFindQuery = StateEffect.define<FindQuery>();
export const setFindOpen = StateEffect.define<boolean>();
/** A step of the find bar, or null when it stands on no match. */
export const setFindMatch = StateEffect.define<Match | null>();
export const showAllMatches = StateEffect.define<readonly Match[]>();
/** Take the highlights off; the next step still goes on from the match. */
export const clearFindMarks = StateEffect.define<null>();

const CLOSED: NoteFind = {
  query: { search: "", replace: "", caseSensitive: false },
  isOpen: false,
  current: null,
  isAtCurrent: false,
  all: [],
  isMarked: true,
};

const NOWHERE = {
  current: null,
  isAtCurrent: false,
  all: [] as Match[],
  isMarked: true,
};

/** Whether two queries match the same text; the replacement does not count. */
export function sameSearch(one: FindQuery, other: FindQuery): boolean {
  return (
    one.search === other.search && one.caseSensitive === other.caseSensitive
  );
}

function withEffect(find: NoteFind, effect: StateEffect<unknown>): NoteFind {
  if (effect.is(setFindQuery)) {
    return sameSearch(find.query, effect.value)
      ? { ...find, query: effect.value }
      : { ...find, ...NOWHERE, query: effect.value };
  }
  if (effect.is(setFindOpen)) {
    const query = effect.value ? { ...find.query, search: "" } : find.query;
    return { ...find, ...NOWHERE, query, isOpen: effect.value };
  }
  if (effect.is(setFindMatch)) {
    const current = effect.value;
    const isAtCurrent = current !== null;
    return { ...find, ...NOWHERE, current, isAtCurrent };
  }
  if (effect.is(clearFindMarks)) {
    return { ...find, all: NOWHERE.all, isMarked: false };
  }
  return effect.is(showAllMatches)
    ? { ...find, all: effect.value, isMarked: true }
    : find;
}

/**
 * `match` moved along with the text, or null when the edit changes its
 * inside. Text put just before or after it stays outside.
 */
function moved({ from, to }: Match, changes: ChangeDesc): Match | null {
  let isEdited = false;
  changes.iterChangedRanges((fromOld, toOld) => {
    isEdited ||= fromOld < to && toOld > from;
  });
  return isEdited
    ? null
    : { from: changes.mapPos(from, 1), to: changes.mapPos(to, -1) };
}

/** The state after the edit and selection of `transaction`. */
function carried(find: NoteFind, transaction: Transaction): NoteFind {
  const { changes, docChanged, selection, effects } = transaction;
  let next = find;
  // A step or a replacement drops Find all's matches: nothing to move then.
  const steps = effects.some((effect) => effect.is(setFindMatch));
  if (docChanged) {
    const current = next.current && moved(next.current, changes);
    // An edit inside the current match takes the other highlights with it.
    const isLost = next.current !== null && current === null;
    next = {
      ...next,
      current,
      all:
        steps || isLost
          ? []
          : next.all.flatMap((one) => moved(one, changes) ?? []),
    };
  }
  // The same value when nothing moved, so the highlights are not drawn again.
  return selection && next.isAtCurrent ? { ...next, isAtCurrent: false } : next;
}

export const noteFind = StateField.define<NoteFind>({
  create: () => CLOSED,
  update: (find, transaction) =>
    transaction.effects.reduce(withEffect, carried(find, transaction)),
});

export function noteFindState(state: EditorState): NoteFind {
  return state.field(noteFind, false) ?? CLOSED;
}

/** The open bar's current match, where its next step goes on from. */
export function currentFindMatch(state: EditorState): Match | null {
  const { isOpen, current } = noteFindState(state);
  return isOpen ? current : null;
}

/** The current match while it is highlighted. */
export function markedFindMatch(state: EditorState): Match | null {
  return noteFindState(state).isMarked ? currentFindMatch(state) : null;
}

/** The matches Find all highlights, while the bar is open. */
export function findAllMatches(state: EditorState): readonly Match[] {
  const { isOpen, all } = noteFindState(state);
  return isOpen ? all : NOWHERE.all;
}

/** Every highlighted match: the current one, and then those of Find all. */
export function highlightedMatches(state: EditorState): readonly Match[] {
  const current = markedFindMatch(state);
  const all = findAllMatches(state);
  return current ? [current, ...all] : all;
}

/** Where Find stands, if the reader has not moved since it went there. */
export function findPlace(state: EditorState): SelectionRange | undefined {
  const { current, isAtCurrent } = noteFindState(state);
  return current && isAtCurrent
    ? EditorSelection.range(current.from, current.to)
    : undefined;
}

// Typing in the field searches the same text again and again. One folding of
// a note is kept: it is as long as the note.
const folded = new WeakMap<Text, { key: string; note: FoldedNote }>();

function foldedNote(
  doc: Text,
  options: FoldOptions,
  decomposes: string,
): FoldedNote {
  const key = `${options.caseSensitive} ${options.keepsMarks} ${decomposes}`;
  let kept = folded.get(doc);
  if (kept?.key !== key) {
    kept = { key, note: new FoldedNote(doc.toString(), options, decomposes) };
    folded.set(doc, kept);
  }
  return kept.note;
}

/** The matches of one query in one note. */
export interface NoteMatches {
  next(from: number): Match | undefined;
  previous(to: number): Match | undefined;
  all(limit: number): Match[];
}

export function matchesIn(doc: Text, query: FindQuery): NoteMatches {
  const options = {
    caseSensitive: query.caseSensitive,
    keepsMarks: /^[\u0300-\u036f]/u.test(query.search),
  };
  const needle = new FoldedNote(query.search, options, KANA_AND_HANGUL).text;
  const decomposes = composedIn(needle);
  const note = () => foldedNote(doc, options, decomposes);
  return {
    next: (from) => (needle ? note().next(needle, from) : undefined),
    previous: (to) => (needle ? note().previous(needle, to) : undefined),
    all: (limit) => (needle ? note().all(needle, limit) : []),
  };
}
