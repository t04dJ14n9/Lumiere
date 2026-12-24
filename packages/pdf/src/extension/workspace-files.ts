import * as vscode from "vscode";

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
 * A file's path in its vault, as Copy Link for Notes writes it: the vault is
 * the nearest folder up to the workspace folder that holds `.obsidian`, else
 * the workspace folder. Undefined outside every workspace folder.
 */
export async function pathInVault(
  file: vscode.Uri,
): Promise<string | undefined> {
  const workspace = vscode.workspace.getWorkspaceFolder(file);
  if (!workspace) {
    return undefined;
  }
  const folders = foldersUpTo(file, workspace.uri);
  // The workspace folder is the root with or without a marker there.
  const markers = await Promise.all(folders.slice(0, -1).map(isVaultFolder));
  const vault = folders[markers.indexOf(true)] ?? workspace.uri;
  const prefix = vault.path.endsWith("/") ? vault.path : vault.path + "/";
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
