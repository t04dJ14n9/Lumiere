import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { restoredSelection } from "../../webview/ui/editor-focus";

export interface OpeningSelection {
  anchor: number;
  head: number;
  /**
   * 0-based source line that must stay at the top of the viewport after open
   * (reclaim / Chat dismiss). When set, scroll uses y:"start" instead of
   * centering the selection.
   */
  topLine?: number;
  /** A caret carried over with the view: it is not a placed one. */
  isCarried?: boolean;
}

/**
 * The range a Search match should already occupy when the editor is created.
 * A caret at offset 0 is the default empty editor, not a match — unless a
 * topLine asks to preserve the native viewport.
 */
export function openingEditorSelection(
  length: number,
  selection: OpeningSelection | undefined,
): OpeningSelection | undefined {
  if (!selection) {
    return undefined;
  }
  const anchor = clampOffset(selection.anchor, length);
  const head = clampOffset(selection.head, length);
  if (anchor === 0 && head === 0 && selection.topLine === undefined) {
    return undefined;
  }
  return {
    anchor,
    head,
    ...(selection.topLine !== undefined ? { topLine: selection.topLine } : {}),
    ...(selection.isCarried ? { isCarried: true } : {}),
  };
}

/**
 * Select and scroll before the browser paints. Search matches center; a
 * transferred topLine pins that source line to the top of the viewport.
 * Returns `showAgain` for an asked-for line.
 */
export function placeOpeningSelection(
  view: EditorView,
  selection: OpeningSelection | undefined,
): (() => void) | undefined {
  const opening = openingEditorSelection(view.state.doc.length, selection);
  if (!opening) {
    return;
  }
  // CodeMirror shows a target's head when it cannot show the whole range, so
  // the range's start is the head: the link's first line.
  const start = Math.min(opening.anchor, opening.head);
  const range = EditorSelection.range(
    Math.max(opening.anchor, opening.head),
    start,
  );
  const effects = [];
  if (opening.topLine !== undefined) {
    const lineNumber = Math.min(
      Math.max(opening.topLine, 0) + 1,
      view.state.doc.lines,
    );
    effects.push(
      EditorView.scrollIntoView(view.state.doc.line(lineNumber).from, {
        y: "start",
      }),
    );
  } else {
    effects.push(EditorView.scrollIntoView(range, { y: "center" }));
  }
  // Anything else is a jump; the top of the note is where every note opens.
  const isCarried =
    opening.isCarried === true || opening.anchor + opening.head === 0;
  view.dispatch({
    selection: { anchor: opening.anchor, head: opening.head },
    effects,
    annotations: restoredSelection.of(isCarried),
  });
  // The text editor's lines are lower, so what it had in view can be below
  // VSCodian's; the line someone asked for comes before the top line then.
  if (isCarried) {
    return;
  }
  const show = showAgain(view);
  if (opening.topLine !== undefined) {
    show();
  }
  return show;
}

/**
 * Bring the selection's start into view, unless the reader has since moved the
 * caret. For an asked-for line once every feature has loaded: until then a
 * table is a stand-in, and a line inside it has no place.
 */
export function showAgain(view: EditorView): () => void {
  const placed = view.state.selection;
  return () => {
    const { from, to } = placed.main;
    if (view.state.selection === placed && !isInView(view, from)) {
      view.dispatch({
        effects: EditorView.scrollIntoView(EditorSelection.range(to, from), {
          y: "center",
        }),
      });
    }
  };
}

/** Whether `position` is in view. Lays the editor out to tell. */
function isInView(view: EditorView, position: number): boolean {
  const caret = view.coordsAtPos(position);
  const box = view.scrollDOM.getBoundingClientRect();
  return caret !== null && caret.top >= box.top && caret.bottom <= box.bottom;
}

function clampOffset(offset: number, length: number): number {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return 0;
  }
  return Math.min(offset, length);
}
