import * as vscode from "vscode";
import { contained } from "./navigation-containment";

/**
 * The folder note a click on a folder link opens: `folderNote` inside the
 * folder when it is a file, and nothing with the setting empty. A note that
 * would leave the vault throws, as any link does. The name is matched as the file system matches
 * it, so on a case-sensitive disk `Index.md` is not `index.md`, while the
 * vault index, which ignores case, names it (DESIGN §12.3).
 */
export async function folderNoteIn(
  base: vscode.Uri,
  folder: vscode.Uri,
  folderNote: string,
): Promise<vscode.Uri | undefined> {
  if (!folderNote) {
    return undefined;
  }
  const note = vscode.Uri.joinPath(folder, folderNote);
  await contained(base, note);
  try {
    const stat = await vscode.workspace.fs.stat(note);
    return stat.type & vscode.FileType.File ? note : undefined;
  } catch (error) {
    if (
      error instanceof vscode.FileSystemError &&
      error.code === "FileNotFound"
    ) {
      return undefined;
    }
    throw error;
  }
}
