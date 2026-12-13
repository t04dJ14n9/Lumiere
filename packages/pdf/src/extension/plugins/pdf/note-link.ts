import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import { NOTE_LINK_COMMAND_IDS } from "../../../shared/command-ids";
import { noteLinkText, pageLinkText } from "../../../shared/note-link-text";
import { isRegionsEnabled } from "../pdfRegions/regions-enabled";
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
 * Clipboard only. With a selection, copies its quote and page links;
 * otherwise the reading page's link. Returns whether something was copied.
 */
export async function copyLinkForNotes(panel: PdfPanel): Promise<boolean> {
  const path = await linkPathInVault(panel.uri);
  if (path === undefined) {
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
        { regionsEnabled: isRegionsEnabled() },
      )
    : page && pageLinkText({ path }, page);
  if (!text) {
    void vscode.window.showWarningMessage(t("Open a PDF page to copy a link."));
    return false;
  }
  await vscode.env.clipboard.writeText(text);
  return true;
}

/**
 * The PDF's path in the vault a note links from, behind no leading `/`. The
 * vault's folder is the nearest folder, from the PDF's own up to its workspace
 * folder, that holds a `.obsidian` folder, else the workspace folder: a note
 * resolves `/` from its vault's root, so a vault below the workspace folder
 * must be named from there. Only those folders are looked at, so no vault is
 * scanned. Undefined when the PDF is outside every workspace folder.
 */
async function linkPathInVault(file: vscode.Uri): Promise<string | undefined> {
  const workspace = vscode.workspace.getWorkspaceFolder(file);
  if (!workspace) {
    return undefined;
  }
  const folders = foldersUpTo(file, workspace.uri);
  const markers = await Promise.all(folders.map(isVaultFolder));
  const vault = folders[markers.indexOf(true)] ?? workspace.uri;
  const prefix = vault.path.endsWith("/") ? vault.path : `${vault.path}/`;
  return file.path.slice(prefix.length);
}

/** The folders from the PDF's own up to the workspace folder, nearest first. */
function foldersUpTo(file: vscode.Uri, workspace: vscode.Uri): vscode.Uri[] {
  const base = workspace.path.replace(/\/+$/, "");
  const inside = (folder: vscode.Uri) =>
    folder.path.length > base.length + 1 && folder.path.startsWith(`${base}/`);
  const folders: vscode.Uri[] = [];
  for (
    let folder = vscode.Uri.joinPath(file, "..");
    inside(folder);
    folder = vscode.Uri.joinPath(folder, "..")
  ) {
    folders.push(folder);
  }
  folders.push(workspace);
  return folders;
}

/** Whether a folder holds Obsidian's vault marker, a `.obsidian` folder. */
async function isVaultFolder(folder: vscode.Uri): Promise<boolean> {
  try {
    const stat = await vscode.workspace.fs.stat(
      vscode.Uri.joinPath(folder, ".obsidian"),
    );
    return (stat.type & vscode.FileType.Directory) !== 0;
  } catch {
    return false;
  }
}
