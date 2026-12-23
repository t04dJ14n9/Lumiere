import { isMarkdownPath } from "../../shared/vault-path";
import type { Vault } from "../vault/api";
import type { GraphNote } from "./project";

export function indexCompleteness(
  isPartial: boolean,
  missingMetadata: boolean,
): "ready" | "partial" | "indexing" {
  if (isPartial) {
    return "partial";
  }
  if (missingMetadata) {
    return "indexing";
  }
  return "ready";
}

/**
 * Every Markdown note in the vault, plus indexing completeness. Excluded
 * files are left out, as in Obsidian, except `focusPath`: a local graph of an
 * excluded note still has its centre.
 */
export function collectNotes(
  vault: Pick<Vault, "index">,
  focusPath?: string,
): {
  notes: GraphNote[];
  completeness: "ready" | "partial" | "indexing";
} {
  const files = vault.index.files();
  if (!Array.isArray(files)) {
    return { notes: [], completeness: "ready" };
  }
  const notes: GraphNote[] = [];
  let missingMetadata = false;
  for (const file of files) {
    if (
      !isMarkdownPath(file.path) ||
      (file.excluded && file.path !== focusPath)
    ) {
      continue;
    }
    const metadata = vault.index.metadata(file.path);
    if (!metadata) {
      missingMetadata = true;
      notes.push({ path: file.path });
    } else {
      notes.push({ path: file.path, metadata });
    }
  }
  return {
    notes,
    completeness: indexCompleteness(vault.index.isPartial, missingMetadata),
  };
}
