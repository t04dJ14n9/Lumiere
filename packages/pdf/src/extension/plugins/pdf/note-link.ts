import * as vscode from "vscode";
import { VaultLocations } from "../../workspace-files";
import { t } from "@workshop/l10n";
import { NOTE_LINK_COMMAND_IDS } from "../../../shared/command-ids";
import { noteLinkText, pageLinkText } from "../../../shared/note-link-text";
import { isRegionsEnabled } from "../../regions-enabled";
import type { PdfPanel } from "./panel";
import type { PdfPanels } from "./panels";

/**
 * PDF: Copy Link for Notes, a sibling of Copy Link for Agents that writes
 * Markdown a note can follow (`shared/note-link-text.ts`). It is not an
 * agent feature, so it belongs to the viewer and never opens an agent chat.
 */
export function registerCopyLinkForNotes(panels: PdfPanels): vscode.Disposable {
  return vscode.commands.registerCommand(
    NOTE_LINK_COMMAND_IDS.copyLinkForNotes,
    async () => {
      const panel = panels.active;
      if (!panel) {
        return undefined;
      }
      // From the context menu the command can beat the viewer's report.
      await panel.ensureSelection();
      return copyLinkForNotes(panel);
    },
  );
}

/**
 * Clipboard only. With a selection, copies its quote and page links (each
 * naming its passage, when the viewer worked that out);
 * otherwise the reading page's link. Returns whether something was copied.
 */
export async function copyLinkForNotes(panel: PdfPanel): Promise<boolean> {
  const { folder, path } = await new VaultLocations().of(panel.uri);
  if (!folder) {
    // A note opens a link inside its own vault only: a PDF outside every
    // workspace folder has no link a note could follow.
    void vscode.window.showWarningMessage(
      t(
        "A note can only open a PDF in its workspace folder, so Copy Link for Notes needs the PDF to be in one.",
      ),
    );
    return false;
  }
  const selected = panel.selectionSnapshot();
  const page = panel.view?.readingPage ?? panel.view?.page;
  const text = selected
    ? noteLinkText(
        selected.selection,
        { path },
        {
          regionsEnabled: isRegionsEnabled(),
          ...(selected.passages ? { passages: selected.passages } : {}),
        },
      )
    : page && pageLinkText({ path }, page);
  if (!text) {
    void vscode.window.showWarningMessage(t("Open a PDF page to copy a link."));
    return false;
  }
  await vscode.env.clipboard.writeText(text);
  return true;
}
