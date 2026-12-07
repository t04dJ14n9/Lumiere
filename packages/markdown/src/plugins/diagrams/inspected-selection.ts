import type { EditorView } from "@codemirror/view";
import { inspectedDiagramIn, type InspectedDiagram } from "./inspected-diagram";
import {
  fenceCode,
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
 * a remembered label in the note behind it is not what a command run now
 * means.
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
 * fence when nothing in the clone is selected. Undefined when the drawing is
 * not a fence of this note (an embedded note's), as in the note itself.
 */
function inspectedDiagramSource(
  view: EditorView,
  { clone, original }: InspectedDiagram,
): DiagramSourceRange | undefined {
  let position: number;
  try {
    position = view.posAtDOM(original);
  } catch {
    return undefined;
  }
  const code = fenceCode(view.state, position);
  if (!code) {
    return undefined;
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
