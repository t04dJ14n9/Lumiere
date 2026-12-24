import * as vscode from "vscode";
import type { Context } from "@workshop/core";
import { isTrustedBacklinkNoteUri } from "../../../shared/backlink-note-uri";
import type { PdfPanels } from "../pdf/panels";
import type {} from "../services";

/** Open the note of a backlink overlay the reader clicks. */
export function wireOpenBacklinkNote(ctx: Context, panels: PdfPanels): void {
  ctx.own(
    panels.handle("openBacklinkNote", async (_panel, message) => {
      const uri = trustedNoteUri(message);
      if (!uri) {
        return;
      }
      const opened = await ctx.pdfNoteOpener?.open(
        uri.toString(),
        message.linkOffset,
        groupShowing(uri),
      );
      if (!opened) {
        await openAsText(uri, message.linkOffset);
      }
    }),
    "open backlink note",
  );
}

/** The note a viewer's message names, if the extension may touch it. */
export function trustedNoteUri(message: {
  type: string;
  noteUri: string;
}): vscode.Uri | undefined {
  let uri: vscode.Uri;
  try {
    uri = vscode.Uri.parse(message.noteUri, true);
  } catch {
    return undefined;
  }
  const isTrusted = isTrustedBacklinkNoteUri({
    noteUri: message.noteUri,
    scheme: uri.scheme,
    path: uri.path,
    inWorkspace: vscode.workspace.getWorkspaceFolder(uri) !== undefined,
  });
  if (!isTrusted) {
    console.warn(`[pdfBacklinks] refused ${message.type} (${uri.scheme})`);
    return undefined;
  }
  return uri;
}

/** The editor group that shows `uri`, or else the first with a tab of it. */
function groupShowing(uri: vscode.Uri): number | undefined {
  const key = uri.toString();
  const isNote = (tab: vscode.Tab | undefined) =>
    (tab?.input as { uri?: vscode.Uri } | undefined)?.uri?.toString() === key;
  const groups = vscode.window.tabGroups.all;
  const group =
    groups.find(({ activeTab }) => isNote(activeTab)) ??
    groups.find(({ tabs }) => tabs.some(isNote));
  return group?.viewColumn;
}

async function openAsText(uri: vscode.Uri, offset: number): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(document);
  const position = document.positionAt(offset);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(
    new vscode.Range(position, position),
    vscode.TextEditorRevealType.InCenterIfOutsideViewport,
  );
}
