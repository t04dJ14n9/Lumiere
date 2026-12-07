import * as path from "node:path";
import { realpathSync, statSync } from "node:fs";
import * as vscode from "vscode";
import { inProtectedFolder } from "../shared/annotation-store";

export const PROTECTED_FOLDERS = "lumiere.pdf.annotations.protectedFolders";

/**
 * Whether the PDF is in one of `lumiere.pdf.annotations.protectedFolders`
 * (a vault's sources, which must not change), so Lumiere never writes it.
 *
 * Asked of the path the editor names, as relative to the workspace folder,
 * and of the file's real path so aliases of a protected directory are covered.
 */
export function isProtectedPdf(uri: vscode.Uri): boolean {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) {
    return false;
  }
  const setting = vscode.workspace
    .getConfiguration(undefined, uri)
    .get<string[]>(PROTECTED_FOLDERS, [".raw"]);
  const folders = Array.isArray(setting)
    ? setting.filter((f) => typeof f === "string")
    : [];
  if (inProtectedFolder(vscode.workspace.asRelativePath(uri, false), folders)) {
    return true;
  }
  // Only local files have a real path; elsewhere the editor's own is all there is.
  if (uri.scheme !== "file" || folder.uri.scheme !== "file") {
    return false;
  }
  const parent = realPath(path.dirname(uri.fsPath));
  const target = path.dirname(realPath(uri.fsPath));
  const directories = new Set([...ancestors(parent), ...ancestors(target)]);
  return folders.some((name) =>
    protectsDirectory(folder.uri.fsPath, name, directories),
  );
}

function protectsDirectory(
  root: string,
  name: string,
  directories: ReadonlySet<string>,
): boolean {
  const parts = name.split(/[\\/]/u).filter((part) => part && part !== ".");
  if (!parts.length || parts.includes("..")) {
    return false;
  }
  const candidate = realPath(path.join(root, ...parts));
  if (directories.has(candidate)) {
    return true;
  }
  // realpath can preserve the caller's spelling on case-insensitive mounts.
  for (const directory of directories) {
    if (
      directory.toLowerCase() === candidate.toLowerCase() &&
      sameDirectory(directory, candidate)
    ) {
      return true;
    }
  }
  return false;
}

function* ancestors(directory: string): Iterable<string> {
  let current = directory;
  while (true) {
    yield current;
    const parent = path.dirname(current);
    if (parent === current) {
      return;
    }
    current = parent;
  }
}

function sameDirectory(a: string, b: string): boolean {
  const left = statSync(a, { bigint: true, throwIfNoEntry: false });
  const right = statSync(b, { bigint: true, throwIfNoEntry: false });
  return !!left && left.dev === right?.dev && left.ino === right.ino;
}

function realPath(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    return file;
  }
}
