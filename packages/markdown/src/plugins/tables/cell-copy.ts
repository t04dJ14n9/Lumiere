import type { Extension } from "@codemirror/state";
import { LINE_TYPE } from "../../markdown/clipboard-html";
import { EditorView } from "@codemirror/view";
import {
  cellFlavours,
  cellLine,
  shownCellText,
  type RenderCell,
} from "../../markdown/tables/clipboard-formats";

/**
 * Copy and Cut of an open cell's text, as Obsidian makes them: the text as it
 * reads (`|` and line breaks, not `\|` and `<br>`), and with only a caret the
 * caret's line, marked as a line.
 */
export function cellCopy(render: RenderCell): Extension {
  const handle = (event: ClipboardEvent, view: EditorView) =>
    copyFromCell(event, view, render);
  return [
    // Text dragged out of the cell reads the same way.
    EditorView.clipboardOutputFilter.of(shownCellText),
    EditorView.domEventHandlers({ copy: handle, cut: handle }),
  ];
}

function copyFromCell(
  event: ClipboardEvent,
  view: EditorView,
  render: RenderCell,
): boolean {
  const { from, to, empty } = view.state.selection.main;
  const source = view.state.doc.toString();
  const copied = empty ? cellLine(source, from) : { from, to, end: to };
  if (!event.clipboardData) {
    return false;
  }
  event.preventDefault();
  const text = source.slice(copied.from, copied.to);
  for (const [type, value] of cellFlavours(text, render)) {
    event.clipboardData.setData(type, value);
  }
  if (empty) {
    event.clipboardData.setData(LINE_TYPE, "true");
  }
  if (event.type === "cut" && !view.state.readOnly) {
    view.dispatch({
      changes: { from: copied.from, to: copied.end },
      selection: { anchor: copied.from },
      userEvent: "delete.cut",
    });
  }
  return true;
}

/**
 * Such a line pastes into the note as CodeMirror's own line copies do: a line
 * of its own above the caret's.
 */
export const pasteCellLine = EditorView.domEventHandlers({
  paste(event, view) {
    const data = event.clipboardData;
    const { ranges, main } = view.state.selection;
    const isAtCaret = ranges.length === 1 && main.empty;
    if (!isAtCaret || view.state.readOnly || !data?.types.includes(LINE_TYPE)) {
      return false;
    }
    const insert = `${data.getData("text/plain")}\n`;
    view.dispatch({
      changes: { from: view.state.doc.lineAt(main.head).from, insert },
      selection: { anchor: main.head + insert.length },
      userEvent: "input.paste",
      scrollIntoView: true,
    });
    return true;
  },
});
