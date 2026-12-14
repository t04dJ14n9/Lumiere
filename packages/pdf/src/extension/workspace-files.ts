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

/**
 * Copy Link for Notes and both sides of a backlink use the nearest
 * .obsidian folder. Share concurrent marker checks across a vault scan.
 */
export class VaultLocations {
  private readonly markers = new Map<string, Promise<boolean>>();

  clear(): void {
    this.markers.clear();
  }

  async of(file: vscode.Uri): Promise<PdfFile> {
    const workspace = vscode.workspace.getWorkspaceFolder(file);
    if (!workspace) {
      return workspaceLocation(file);
    }
    const folders = foldersUpTo(file, workspace.uri);
    // The workspace folder is the root with or without a marker there.
    const markers = await Promise.all(
      folders.slice(0, -1).map((folder) => this.marked(folder)),
    );
    const vault = folders[markers.indexOf(true)] ?? workspace.uri;
    const prefix = vault.path.endsWith("/") ? vault.path : vault.path + "/";
    return { folder: vault.toString(), path: file.path.slice(prefix.length) };
  }

  private marked(folder: vscode.Uri): Promise<boolean> {
    const key = folder.toString();
    let pending = this.markers.get(key);
    if (!pending) {
      pending = isVaultFolder(folder);
      this.markers.set(key, pending);
    }
    return pending;
  }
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
