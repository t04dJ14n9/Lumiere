import { markdownLinkPath, type LinkFormat } from "../../shared/link-path";
import {
  folderOf,
  lookupKey,
  nameOf,
  relativeLinkPath,
  withoutNoteExtension,
} from "../../shared/vault-path";
import type { VaultFile } from "./api";
import type { FileTable } from "./file-table";

export type { LinkFormat };

/**
 * The text a new link to `target` uses, as Obsidian's `fileToLinktext`. Notes
 * drop their `.md` extension; other files keep theirs.
 */
export function linkText(
  files: FileTable,
  target: VaultFile,
  sourcePath: string,
  format: LinkFormat,
): string {
  if (format === "relative") {
    return withoutNoteExtension(
      relativeLinkPath(
        folderOf(sourcePath),
        target.path,
        (path) => files.find(path) !== undefined,
      ),
    );
  }
  if (format === "shortest" && isUniqueName(files, target)) {
    return withoutNoteExtension(nameOf(target.path));
  }
  return withoutNoteExtension(target.path);
}

/** The path a new Markdown link to `target` writes, as `markdownLinkPath`. */
export function markdownPath(
  files: FileTable,
  target: VaultFile,
  sourcePath: string,
  format: LinkFormat,
): string {
  return markdownLinkPath({
    target: target.path,
    source: sourcePath,
    format,
    isNameUnique: isUniqueName(files, target),
    hasFile: (path) => files.find(path) !== undefined,
  });
}

function isUniqueName(files: FileTable, target: VaultFile): boolean {
  return files.withKey(lookupKey(target.path)).length === 1;
}
