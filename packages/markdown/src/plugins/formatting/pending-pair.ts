import {
  EditorSelection,
  type EditorState,
  Prec,
  StateEffect,
  StateField,
  type ChangeSet,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { activeCompletionStatus } from "../../shared/completion-hooks";
import { editorFocus } from "../../webview/ui/editor-focus";

/** Two marks a format command wrote around a caret. */
interface Pair {
  from: number;
  to: number;
  marker: string;
  keyed: boolean;
  /** Nothing has been typed in it. */
  empty: boolean;
}

const written = StateEffect.define<Pair>();

/** The pairs of `marker` that an edit leaves around its carets. */
export function writtenPairs(
  state: EditorState,
  edit: { changes: ChangeSet; selection: EditorSelection },
  { marker, keyed }: { marker: string; keyed: boolean },
): StateEffect<Pair>[] {
  const doc = edit.changes.apply(state.doc);
  return edit.selection.ranges
    .map(({ head }) => ({
      from: head - marker.length,
      to: head + marker.length,
      marker,
      keyed,
      empty: true,
    }))
    .filter(
      ({ from, to }) =>
        !edit.changes.empty &&
        from >= 0 &&
        doc.sliceString(from, to) === marker + marker,
    )
    .map((pair) => written.of(pair));
}

const openPairs = StateField.define<Pair[]>({
  create: () => [],
  update(pairs, tr) {
    const added = tr.effects.flatMap((e) => (e.is(written) ? [e.value] : []));
    const mapped = pairs.map((pair) => ({
      ...pair,
      from: tr.changes.mapPos(pair.from, 1),
      to: tr.changes.mapPos(pair.to, -1),
    }));
    return [...mapped, ...added]
      .filter(({ from, to, marker }) => to - from >= marker.length * 2)
      .map((pair) => ({
        ...pair,
        empty:
          pair.empty &&
          tr.newDoc.sliceString(pair.from, pair.to) ===
            pair.marker + pair.marker,
      }));
  },
});

/** Every empty pair, or those that hold a caret, or those that hold none. */
function emptyPairs(state: EditorState, { held }: { held?: boolean }) {
  return state
    .field(openPairs)
    .filter(
      ({ from, marker, empty }) =>
        empty &&
        (held === undefined ||
          held ===
            state.selection.ranges.some(
              (range) => range.empty && range.head === from + marker.length,
            )),
    )
    .map(({ from, to }) => ({ from, to }));
}

/** Take out those empty pairs. */
function dropPairs(view: EditorView, which: { held?: boolean }): boolean {
  const changes = emptyPairs(view.state, which);
  if (changes.length) {
    view.dispatch({ changes, userEvent: "delete" });
  }
  return changes.length > 0;
}

/**
 * An empty pair goes once the move that left it is over, or the keyboard is
 * elsewhere, as Obsidian drops an armed format. As part of the move it would
 * change the text under whoever moves the caret, a click on a rendered block
 * for one, who goes on with the positions from before.
 */
const dropLeftPairs = EditorView.updateListener.of((update) => {
  const { view, state, startState, selectionSet } = update;
  // Source mode, and a table's cell, do not track the focus.
  const isBlurred =
    startState.field(editorFocus, false) === true &&
    state.field(editorFocus, false) === false;
  const which = isBlurred ? {} : { held: false };
  const isLeft = isBlurred || selectionSet;
  if (isLeft && !state.readOnly && emptyPairs(state, which).length > 0) {
    queueMicrotask(() => dropPairs(view, which));
  }
});

/** Move carets right before the closing marks of a hotkey's span past them. */
function stepPastMarks(view: EditorView): void {
  const { state } = view;
  const ranges = state.selection.ranges.map((range) => {
    const ended = state
      .field(openPairs)
      .find(
        ({ to, marker, keyed }) =>
          keyed &&
          range.empty &&
          range.head === to - marker.length &&
          state.sliceDoc(range.head, to) === marker,
      );
    return ended ? EditorSelection.cursor(ended.to) : range;
  });
  view.dispatch({
    selection: EditorSelection.create(ranges, state.selection.mainIndex),
  });
}

/** Not while it is only "pending", which it is after most typing. */
const listIsOpen = (state: EditorState) =>
  activeCompletionStatus(state) === "active";

/**
 * Obsidian 1.16 writes a format's marks only once text is typed. Here they are
 * written at once, and taken out again if the reader leaves them empty.
 */
export const pendingPairs: Extension = [
  openPairs,
  dropLeftPairs,
  Prec.highest(
    keymap.of([
      {
        key: "Enter",
        // Never takes the key: the line still breaks.
        run(view) {
          if (!listIsOpen(view.state) && !dropPairs(view, { held: true })) {
            stepPastMarks(view);
          }
          return false;
        },
      },
      {
        key: "Escape",
        run: (view) =>
          !listIsOpen(view.state) && dropPairs(view, { held: true }),
      },
    ]),
  ),
];
