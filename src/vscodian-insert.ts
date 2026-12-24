import type { RootContext } from "@workshop/core";
import { editAtCaret } from "@workshop/markdown/host";
import type { VSCodianNotes } from "./note-inserter";

/** Write at the cursor of one of VSCodian's editors, hidden or not, and go there. */
export function insertIntoVSCodian(root: RootContext): VSCodianNotes["insert"] {
  return async (editorId, plan) => {
    const panel = root
      .service("editors")
      ?.all()
      .find((editor) => editor.id === editorId);
    const documents = root.service("hostDocuments");
    if (!panel || !documents) {
      return false;
    }
    panel.reveal();
    return editAtCaret(documents, panel, (note, head) => {
      const { from, to, insert, caret } = plan(note, head);
      return { edits: [{ from, to, insert }], caret };
    });
  };
}
