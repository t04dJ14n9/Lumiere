import type { EditorView } from "@codemirror/view";
import { fenceOfDrawing } from "./drawing-fence";
import { inspectedDiagramIn, type InspectedDiagram } from "./inspected-diagram";
import {
  projectDiagramSelection,
  selectedDiagramSource,
  type DiagramSourceRange,
} from "./selection";

/**
 * What Copy Link for Agents and Copy Link for Notes refer to in `view`: the
 * source of the diagram the reader has open in the lightbox while there is
 * one, else the text selected in a rendered diagram of the note
 * (`projectDiagramSelection`).
 *
 * The lightbox is modal, so it alone is what the reader sees: a selection or
 * a remembered label in the note behind it, or the editor's own selection, is
 * not what a command run now means. So this is never undefined while it is
 * open.
 */
export function projectDiagramOrInspectorSelection(
  view: EditorView,
): DiagramSourceRange | undefined {
  const inspected = inspectedDiagramIn(view.contentDOM);
  return inspected
    ? inspectedDiagramSource(view, inspected)
    : projectDiagramSelection(view);
}

/**
 * The label selected in the lightbox, mapped as in the note, or the whole
 * fence when nothing in the clone is selected. A drawing that is not a fence
 * of this note (an embedded note's) refers to nothing: an empty range at the
 * caret, which a capture reports as no selection, rather than undefined,
 * which would capture the hidden editor's selection.
 */
function inspectedDiagramSource(
  view: EditorView,
  { clone, original }: InspectedDiagram,
): DiagramSourceRange {
  const code = fenceOfDrawing(view, original);
  if (!code) {
    const { head } = view.state.selection.main;
    return { from: head, to: head };
  }
  const selection = view.contentDOM.ownerDocument.getSelection();
  if (
    !selection ||
    selection.rangeCount === 0 ||
    selection.isCollapsed ||
    !clone.contains(selection.anchorNode) ||
    !clone.contains(selection.focusNode)
  ) {
    return code;
  }
  return selectedDiagramSource(view.state, code, clone, selection);
}
