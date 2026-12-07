import type { MentionLine } from "../../markdown/mentions";
import type { NoteMetadata } from "../../markdown/metadata";
import type { VaultFile } from "../vault/api";

interface Scanned {
  /** The names and options the lines were found for. */
  key: string;
  metadata: NoteMetadata;
  mtime: number;
  size: number;
  lines: MentionLine[];
}

/**
 * The unlinked mentions found in each note, kept while the note's text
 * cannot have changed. Unlinked mentions read and parse every note of the
 * vault, and the view refreshes after each typing pause, so without this one
 * pause in one note costs a read and parse of the whole vault.
 *
 * The index parses a note again whenever its text changes, unsaved text
 * included, and then holds a new metadata object (the same text gives the
 * same one). So a note whose metadata object, time and size are those it was
 * scanned with has the same text. A note the index has not parsed is never
 * kept.
 */
export class UnlinkedCache {
  private readonly scanned = new Map<string, Scanned>();

  find(
    file: VaultFile,
    metadata: NoteMetadata | undefined,
    key: string,
  ): MentionLine[] | undefined {
    const kept = this.scanned.get(file.path);
    const isCurrent =
      kept !== undefined &&
      kept.metadata === metadata &&
      kept.key === key &&
      kept.mtime === file.mtime &&
      kept.size === file.size;
    return isCurrent ? kept.lines : undefined;
  }

  keep(
    file: VaultFile,
    metadata: NoteMetadata | undefined,
    key: string,
    lines: MentionLine[],
  ): void {
    if (metadata) {
      const { mtime, size } = file;
      this.scanned.set(file.path, { key, metadata, mtime, size, lines });
    }
  }

  /** Forget the notes a finished scan did not visit: deleted, or not candidates now. */
  retain(visited: ReadonlySet<string>): void {
    for (const path of this.scanned.keys()) {
      if (!visited.has(path)) {
        this.scanned.delete(path);
      }
    }
  }
}
