import type { PickItem } from "../../shared/host";
import { isMarkdownPath, withoutNoteExtension } from "../../shared/vault-path";
import { safeRelative } from "../../shared/workspace-path";
import type { VaultFile } from "../vault/api";

/** The configured folder as a vault path, or undefined when it is unset or escapes. */
export function templateFolder(setting: string): string | undefined {
  return safeRelative(setting.trim().replace(/^\/+/, ""));
}

/** Markdown files anywhere under `folder`, sorted by path. */
export function templateFiles(
  files: readonly VaultFile[],
  folder: string,
): VaultFile[] {
  const prefix = `${folder}/`;
  return files
    .filter((file) => isMarkdownPath(file.path) && file.path.startsWith(prefix))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** Picker rows named by their path inside the folder, filtered by `query`. */
export function templatePickItems(
  files: readonly VaultFile[],
  folder: string,
  query: string,
): PickItem<VaultFile>[] {
  const needle = query.trim().toLowerCase();
  return files
    .map((file) => ({
      label: withoutNoteExtension(file.path.slice(folder.length + 1)),
      value: file,
    }))
    .filter((item) => item.label.toLowerCase().includes(needle));
}
