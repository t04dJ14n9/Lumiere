import type { MentionLine } from "../../markdown/mentions";

interface Scanned {
  /** The names and options the lines were found for. */
  key: string;
  /** The note's `VaultIndex.revision` before its text was read. */
  revision: number;
  lines: MentionLine[];
}

/**
 * The unlinked mentions found in each note, kept while the note's text cannot
 * have changed. Unlinked mentions read and parse every note of the vault, and
 * the view refreshes after each typing pause, so without this one pause in
 * one note costs a read and parse of the whole vault. The view keeps the
 * lines of linking notes in a second one.
 *
 * The text cannot have changed while the note's `VaultIndex.revision` is the
 * one taken before the text was read: the revision rises on every file event
 * (whatever its time and size say) and on every change of an open document,
 * before the index parses it. So a text read after the revision was taken is
 * never kept for a later one, and an edit undone before the index sees it
 * still leaves a new revision behind.
 */
export class UnlinkedCache {
  private readonly scanned = new Map<string, Scanned>();

  find(path: string, revision: number, key: string): MentionLine[] | undefined {
    const kept = this.scanned.get(path);
    const isCurrent =
      kept !== undefined && kept.revision === revision && kept.key === key;
    return isCurrent ? kept.lines : undefined;
  }

  keep(
    path: string,
    revision: number,
    key: string,
    lines: MentionLine[],
  ): void {
    this.scanned.set(path, { key, revision, lines });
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
