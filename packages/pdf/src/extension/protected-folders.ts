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
 * and of the file's real path: a link from elsewhere in the vault to a
 * protected folder reaches the same file, and so does opening the protected
 * folder itself as the workspace folder.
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
  const root = realPath(folder.uri.fsPath);
  const parent = realPath(path.dirname(uri.fsPath));
  const target = path.dirname(realPath(uri.fsPath));
  const directories = new Set([...ancestors(parent), ...ancestors(target)]);
  return folders.some(
    (name) =>
      protectsDirectory(root, name, directories) ||
      (root !== folder.uri.fsPath &&
        protectsDirectory(folder.uri.fsPath, name, directories)),
  );
}

/** A configured directory, or a workspace opened inside that directory. */
function protectsDirectory(
  root: string,
  name: string,
  directories: ReadonlySet<string>,
): boolean {
  const parts = name.split(/[\\/]/u).filter((part) => part && part !== ".");
  if (!parts.length || parts.includes("..")) {
    return false;
  }
  for (const base of ancestors(root)) {
    const candidate = path.join(base, ...parts);
    // Only the workspace itself interprets settings relative to its root.
    // Its ancestors matter when the workspace is inside the configured folder.
    if (base !== root && !isAtOrBelow(root, candidate)) {
      continue;
    }
    const resolved = realPath(candidate);
    if (directories.has(resolved)) {
      return true;
    }
    // realpath can preserve the caller's spelling on case-insensitive mounts.
    // Compare identities there so separate directories on a case-sensitive
    // volume (including macOS) keep their own policy.
    for (const directory of directories) {
      if (
        directory.toLowerCase() === resolved.toLowerCase() &&
        sameDirectory(directory, candidate)
      ) {
        return true;
      }
    }
  }
  return false;
}

function isAtOrBelow(directory: string, ancestor: string): boolean {
  const relative = path.relative(
    ancestor.toLowerCase(),
    directory.toLowerCase(),
  );
  return (
    relative !== ".." &&
    !relative.startsWith(".." + path.sep) &&
    !path.isAbsolute(relative)
  );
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
