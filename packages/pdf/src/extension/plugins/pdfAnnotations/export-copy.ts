import * as fs from "node:fs/promises";
import * as vscode from "vscode";

/**
 * Why a copy of `source` may not go to `target`, or undefined when it may. The
 * copy is a new file: a file already at `target` is refused by
 * `writeNewCopy`, whatever the save dialog said. A protected folder holds
 * sources that must not change, so a copy is not written there either.
 */
export function copyRefusal(
  source: vscode.Uri,
  target: vscode.Uri,
  isProtected: (uri: vscode.Uri) => boolean,
): "source" | "protected" | undefined {
  if (target.toString() === source.toString()) {
    return "source";
  }
  return isProtected(target) ? "protected" : undefined;
}

/**
 * Create `target` with `bytes`, and fail with `EEXIST` if anything is there,
 * a symbolic link included, since the write never follows a link. Other
 * providers cannot create exclusively, so they check first.
 */
export async function writeNewCopy(
  target: vscode.Uri,
  bytes: Uint8Array,
): Promise<void> {
  if (target.scheme === "file") {
    await fs.writeFile(target.fsPath, bytes, { flag: "wx" });
    return;
  }
  const exists = await vscode.workspace.fs.stat(target).then(
    () => true,
    () => false,
  );
  if (exists) {
    throw Object.assign(new Error(`${target.toString()} already exists`), {
      code: "EEXIST",
    });
  }
  await vscode.workspace.fs.writeFile(target, bytes);
}
