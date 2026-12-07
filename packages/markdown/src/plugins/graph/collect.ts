import { isMarkdownPath } from "../../shared/vault-path";
import type { Vault } from "../vault/api";
import type { GraphNote } from "./project";

/**
 * At this many notes the index is treated as partial: the vault keeps this
 * many notes and, apart, as many other files. Its own limit stays private.
 */
export const PARTIAL_FILE_COUNT = 50_000;

export function indexCompleteness(
  noteCount: number,
  missingMetadata: boolean,
): "ready" | "partial" | "indexing" {
  if (noteCount >= PARTIAL_FILE_COUNT) {
    return "partial";
  }
  if (missingMetadata) {
    return "indexing";
  }
  return "ready";
}

/** Every Markdown note in the vault, plus indexing completeness. */
export function collectNotes(vault: Vault): {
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
    if (!isMarkdownPath(file.path)) {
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
    completeness: indexCompleteness(notes.length, missingMetadata),
  };
}
