import type { VaultFile, VaultIndex } from "../vault/api";
import { isMarkdownPath, nameOf } from "../../shared/vault-path";
import {
  linkSyntax,
  linkpathOf,
  vaultLinks,
} from "../../markdown/metadata/linkpaths";

/** Obsidian's own non-note file types, which it does not offer as attachments either. */
const NOT_ATTACHMENTS = new Set(["canvas", "base"]);

/**
 * The attachments that only the notes at `deleted` (vault paths) link to, as
 * Obsidian offers them when a note is deleted: files they link or embed that
 * no other note links to, and that are not going away with them.
 *
 * A file whose name another file shares is ambiguous, so it is never offered.
 */
export function unlinkedAttachments(
  index: VaultIndex,
  deleted: readonly string[],
): VaultFile[] {
  const going = new Set(deleted);
  const linked = new Map<string, VaultFile>();
  for (const note of deleted) {
    const metadata = index.metadata(note);
    for (const link of metadata ? vaultLinks(metadata) : []) {
      const file = index.resolveLink(linkpathOf(link)!, note, linkSyntax(link));
      if (file && !going.has(file.path) && isAttachment(file)) {
        linked.set(file.path, file);
      }
    }
  }
  return onlyLinkedFrom(index, [...linked.values()], going);
}

/**
 * The files of `candidates` that no note outside `notes` links to and whose
 * name no other file shares.
 */
export function onlyLinkedFrom(
  index: VaultIndex,
  candidates: readonly VaultFile[],
  notes: ReadonlySet<string>,
): VaultFile[] {
  const unused = candidates.filter((file) =>
    index.backlinks(file.path).every((link) => notes.has(link.path)),
  );
  return withUniqueNames(index, unused);
}

function isAttachment(file: VaultFile): boolean {
  return (
    !isMarkdownPath(file.path) &&
    !NOT_ATTACHMENTS.has(file.extension.toLowerCase())
  );
}

/**
 * Drops a file whose name another file in the vault shares, in any case: a
 * link to it may name either file. Ambiguous targets are never removed.
 */
function withUniqueNames(
  index: VaultIndex,
  candidates: readonly VaultFile[],
): VaultFile[] {
  if (candidates.length === 0) {
    return [];
  }
  const counts = new Map<string, number>();
  for (const file of index.files()) {
    const name = nameKey(file.path);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return candidates.filter((file) => counts.get(nameKey(file.path)) === 1);
}

function nameKey(path: string): string {
  return nameOf(path).toLowerCase();
}
