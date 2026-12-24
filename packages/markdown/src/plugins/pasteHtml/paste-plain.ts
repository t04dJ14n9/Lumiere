import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/**
 * The note menu's Paste as plain text: the clipboard's text as it is, with no
 * HTML conversion. Several carets take one line each when the counts match, as
 * CodeMirror's own paste does.
 */
export async function pastePlainText(
  view: EditorView,
  read: () => Promise<string>,
): Promise<boolean> {
  const text = await read();
  const { state } = view;
  if (!text || state.readOnly || !view.dom.isConnected) {
    return false;
  }
  const lines = state.toText(text);
  let line = 1;
  const perCaret =
    state.selection.ranges.length > 1 &&
    lines.lines === state.selection.ranges.length;
  view.dispatch(
    state.changeByRange((range) => {
      const insert = perCaret ? state.toText(lines.line(line++).text) : lines;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + insert.length),
      };
    }),
    { userEvent: "input.paste", scrollIntoView: true },
  );
  return true;
}
