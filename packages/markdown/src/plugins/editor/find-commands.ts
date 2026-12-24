/**
 * What the find bar and its keys do to the note. With the bar open a step
 * leaves the selection alone and only moves the current match, from which the
 * next step goes on; Escape in the bar selects it. With the bar closed F3 has
 * no highlight, so it selects.
 */

import { EditorSelection } from "@codemirror/state";
import type { EditorState, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { foldedRanges, unfoldEffect } from "@codemirror/language";
import { t } from "@workshop/l10n";
import {
  currentFindMatch,
  findPlace,
  matchesIn,
  noteFindState,
  setFindMatch,
  setFindOpen,
  showAllMatches,
  type Match,
  type NoteMatches,
} from "../../shared/note-find";

/** Characters of the line read out on each side of a match. */
const ANNOUNCED_MARGIN = 30;

function searched(state: EditorState) {
  return matchesIn(state.doc, noteFindState(state).query);
}

/**
 * The bar floats over the top of the note: up to 72px with Replace, and more
 * once its rows wrap in a narrow pane.
 */
function revealMargin(view: EditorView): number {
  const bar = view.dom?.querySelector<HTMLElement>(".mw-find");
  return Math.max(80, (bar?.offsetHeight ?? 0) + 16);
}

function announcement(state: EditorState, match: Match): string {
  const line = state.doc.lineAt(match.from);
  const text = state.sliceDoc(
    Math.max(line.from, match.from - ANNOUNCED_MARGIN),
    Math.min(line.to, match.to + ANNOUNCED_MARGIN),
  );
  return t("Current match on line {0}: {1}", line.number, text);
}

/** Effects that open every fold hiding part of `match`. */
function unfolding(state: EditorState, { from, to }: Match) {
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(state).between(from, to, (foldFrom, foldTo) => {
    if (foldFrom < to && foldTo > from) {
      effects.push(unfoldEffect.of({ from: foldFrom, to: foldTo }));
    }
  });
  return effects;
}

/** Effects that bring `match` into view, out of any fold. */
function revealing(view: EditorView, match: Match) {
  const range = EditorSelection.range(match.from, match.to);
  return [
    ...unfolding(view.state, match),
    EditorView.scrollIntoView(range, { yMargin: revealMargin(view) }),
  ];
}

/** The first match at or after `position`, wrapping. */
function matchFrom(matches: NoteMatches, position: number): Match | undefined {
  return matches.next(position) ?? matches.next(0);
}

/** Makes `match` current and scrolls to it. */
function goToMatch(view: EditorView, match: Match): void {
  const range = EditorSelection.range(match.from, match.to);
  view.dispatch({
    ...(!noteFindState(view.state).isOpen && { selection: range }),
    effects: [
      setFindMatch.of(match),
      ...revealing(view, match),
      EditorView.announce.of(announcement(view.state, match)),
    ],
    userEvent: "select.search",
  });
}

/**
 * The next or previous match, wrapping around: from the open bar's current
 * match, or else from where the reader is.
 */
export function stepFind(view: EditorView, reverse: boolean): boolean {
  // With the bar closed, the match the reader has not moved from stands for
  // the selection, which cannot follow it into the Properties.
  const { from, to } =
    currentFindMatch(view.state) ??
    findPlace(view.state) ??
    view.state.selection.main;
  const matches = searched(view.state);
  const match = reverse
    ? (matches.previous(from) ?? matches.previous(view.state.doc.length))
    : matchFrom(matches, to);
  if (!match) {
    return false;
  }
  goToMatch(view, match);
  return true;
}

/**
 * As the field changes: the first match at or after the caret (or the end of
 * the selection), wrapping.
 */
export function previewFind(view: EditorView): void {
  const match = matchFrom(searched(view.state), view.state.selection.main.to);
  if (match) {
    goToMatch(view, match);
  } else {
    view.dispatch({ effects: setFindMatch.of(null) });
  }
}

/**
 * Highlights every match and scrolls to the first one. The current match stays
 * where it was.
 */
export function findAll(view: EditorView): void {
  const matches = searched(view.state).all(Infinity);
  if (matches[0]) {
    view.dispatch({
      effects: [
        showAllMatches.of(matches),
        ...revealing(view, matches[0]),
        EditorView.announce.of(t("Matches highlighted: {0}", matches.length)),
      ],
    });
  }
}

/** Replaces the current match and moves on; with none, only moves on. */
export function replaceNext(view: EditorView): void {
  const { state } = view;
  if (state.readOnly) {
    return;
  }
  const match = currentFindMatch(state);
  if (!match) {
    stepFind(view, false);
    return;
  }
  const insert = state.toText(noteFindState(state).query.replace);
  view.dispatch({
    changes: { from: match.from, to: match.to, insert },
    effects: [
      setFindMatch.of(null),
      EditorView.announce.of(
        t("Replaced a match on line {0}", state.doc.lineAt(match.from).number),
      ),
    ],
    userEvent: "input.replace",
  });
  const next = matchFrom(searched(view.state), match.from + insert.length);
  if (next) {
    goToMatch(view, next);
  }
}

/**
 * Replaces every match that the counter counts, as one undo step, then steps
 * on from where the current match was.
 */
export function replaceAll(view: EditorView): void {
  const { state } = view;
  const matches = searched(state).all(Infinity);
  if (state.readOnly || matches.length === 0) {
    return;
  }
  const insert = state.toText(noteFindState(state).query.replace);
  const changes = state.changes(
    matches.map(({ from, to }) => ({ from, to, insert })),
  );
  const current = currentFindMatch(state);
  view.dispatch({
    changes,
    effects: [
      setFindMatch.of(null),
      EditorView.announce.of(t("Matches replaced: {0}", matches.length)),
    ],
    userEvent: "input.replace.all",
  });
  if (!current) {
    stepFind(view, false);
    return;
  }
  const after = changes.mapPos(current.from, -1) + insert.length;
  const next = matchFrom(searched(view.state), after);
  if (next) {
    goToMatch(view, next);
  }
}

/** Closes the bar; from the bar itself, its current match stays selected. */
export function closeFind(view: EditorView, selectsMatch: boolean): void {
  const match = selectsMatch ? currentFindMatch(view.state) : null;
  view.dispatch({
    effects: setFindOpen.of(false),
    ...(match && { selection: { anchor: match.from, head: match.to } }),
  });
}
