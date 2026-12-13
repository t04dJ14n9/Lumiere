import * as vscode from "vscode";
import type { PdfFile } from "../shared/pdf-backlink-index";

/*
 * Where a PDF or note is in the workspace, for every plugin that names one
 * (the agent bridge, backlinks, Copy Link for Notes). Outside any plugin, so
 * none imports another's code for it.
 */

/** The path agents should use: workspace-relative when possible. */
export function displayPath(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false).replaceAll("\\", "/");
}

/**
 * Where a file is for the backlink index: its workspace folder, and its path
 * in it (`displayPath`). That path alone names two files in a multi-root
 * workspace whose folders both hold `papers/a.pdf`. A file outside every
 * folder has no folder (`""`) and its absolute path.
 */
export function workspaceLocation(uri: vscode.Uri): PdfFile {
  return {
    folder: vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() ?? "",
    path: displayPath(uri),
  };
}

/** Whether the folder holds a file at `path`; anything else (even an error) is no. */
export async function isWorkspaceFile(file: PdfFile): Promise<boolean> {
  if (!file.folder) {
    return false;
  }
  try {
    const stat = await vscode.workspace.fs.stat(
      vscode.Uri.joinPath(vscode.Uri.parse(file.folder), file.path),
    );
    return (stat.type & vscode.FileType.File) !== 0;
  } catch {
    return false;
  }
}
