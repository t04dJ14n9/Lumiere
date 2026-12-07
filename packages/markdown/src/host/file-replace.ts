import { lstat, rename } from "node:fs/promises";
import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import type { FileVersion } from "../shared/workspace-files";

/** `WorkspaceFiles.version` on the local disk. */
export async function fileVersion(
  uri: string,
): Promise<FileVersion | undefined> {
  try {
    const info = await lstat(localPath(uri));
    return {
      mtime: info.mtimeMs,
      size: info.size,
      symbolicLink: info.isSymbolicLink(),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

/** `WorkspaceFiles.replace`: Node's rename is rename(2), one step on one disk. */
export async function replaceFile(from: string, to: string): Promise<void> {
  await rename(localPath(from), localPath(to));
}

function localPath(uri: string): string {
  const parsed = vscode.Uri.parse(uri);
  if (parsed.scheme !== "file") {
    throw new Error(t("Only files on this computer can be replaced safely."));
  }
  return parsed.fsPath;
}
