import * as vscode from "vscode";
import type { Context } from "@workshop/core";
import { noteWindow } from "../../../shared/note-window";
import type { PdfPanels } from "../pdf/panels";
import { trustedNoteUri } from "./open-note";

/** Send the card on a highlight the text around one of its links. */
export function wirePreviewNote(ctx: Context, panels: PdfPanels): void {
  ctx.own(
    panels.handle("previewNote", async (panel, message) => {
      const uri = trustedNoteUri(message);
      if (!uri) {
        return;
      }
      // An open document holds the note's unsaved text.
      let document: vscode.TextDocument;
      try {
        document = await vscode.workspace.openTextDocument(uri);
      } catch {
        // Gone since the index read it: the card keeps the note's name.
        return;
      }
      panel.backlinks.answerPreview({
        requestId: message.requestId,
        ...noteWindow(document.getText(), message.linkOffset),
      });
    }),
    "preview note",
  );
}
