import type { Extension } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { inspectorMenuContext } from "../../shared/menu-context";
import { fenceOfDrawing } from "./drawing-fence";
import { inspectedDiagramIn } from "./inspected-diagram";

const CONTEXT_ATTRIBUTE = "data-vscode-context";

/**
 * Gives the open lightbox its menu context when a menu opens in it. The
 * lightbox is outside the editor's element, which carries the note's menu
 * context (editor/menu-context.ts), so without its own a right-click there
 * offers none of the note's items.
 *
 * Only a diagram that is a fence of this note gets it: for any other (an
 * embedded note's) the commands have nothing to refer to, so the menu offers
 * none. Stamped when the menu opens, as the note's is, because the mapping
 * is not known when the dialog is built. The listener is a capture-phase
 * one, so it runs before the bubbling listener VS Code reads the context in.
 */
export function inspectorMenuStamp(): Extension {
  return ViewPlugin.define((view) => {
    const doc = view.contentDOM.ownerDocument;
    const stamp = (event: Event): void => {
      const inspected = inspectedDiagramIn(view.contentDOM);
      if (
        !inspected ||
        !(event.target instanceof Node) ||
        !inspected.dialog.contains(event.target)
      ) {
        return;
      }
      if (fenceOfDrawing(view, inspected.original)) {
        inspected.dialog.setAttribute(
          CONTEXT_ATTRIBUTE,
          inspectorMenuContext(),
        );
      } else {
        inspected.dialog.removeAttribute(CONTEXT_ATTRIBUTE);
      }
    };
    doc.addEventListener("contextmenu", stamp, true);
    return {
      destroy() {
        doc.removeEventListener("contextmenu", stamp, true);
      },
    };
  });
}
