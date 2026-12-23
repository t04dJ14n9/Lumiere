import { EditorView } from "@codemirror/view";
import type { PropertyEditing } from "./editing";

/** Copied properties pasted into the text go to the note's properties. */
export function propertyPaste(editing: PropertyEditing) {
  // The sheet's own widgets ignore editor events, so this sees only text.
  return EditorView.domEventHandlers({
    paste: (event) =>
      editing.pasteProperties(
        event.clipboardData?.getData("obsidian/properties") ?? "",
      ),
  });
}
