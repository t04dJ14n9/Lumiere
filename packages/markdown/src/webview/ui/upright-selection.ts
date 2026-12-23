import { EditorSelection } from "@codemirror/state";

/**
 * CodeMirror maps a selection whose two ends lie inside replaced text to an
 * inverted range (`from` after the replacement, `to` before it). Commands and
 * typing then fail or replace the new text, so such a range becomes a caret
 * after the replacement. Returns `selection` itself when no range is inverted.
 */
export function uprightSelection(selection: EditorSelection): EditorSelection {
  if (selection.ranges.every((range) => range.from <= range.to)) {
    return selection;
  }
  return EditorSelection.create(
    selection.ranges.map((range) =>
      range.from > range.to ? EditorSelection.cursor(range.from) : range,
    ),
    selection.mainIndex,
  );
}
