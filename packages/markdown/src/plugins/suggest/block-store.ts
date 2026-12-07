import type { NoteMetadata } from "../../markdown/metadata";
import type { VaultFile, VaultIndex } from "../vault/api";
import type { Candidate } from "./candidates";

interface Stored {
  metadata: NoteMetadata;
  mtime: number;
  size: number;
  candidates: readonly Candidate[];
}

/**
 * Every block of the notes `[[^^` has read, with the text each came from.
 * One store serves every editor panel on a vault (`blockStoreOf`): each would
 * otherwise keep a copy of the whole vault's blocks.
 *
 * An entry is current only while the note's metadata object, time and size
 * are those it was read with: the index parses a note again whenever its text
 * changes, so no panel has to be told about a change for another's entry to
 * go stale. The store holds at most the vault's notes (`retain`), once, where
 * every panel kept its own copy; it never drops a note that is there, so a
 * large vault offers every block as it did.
 */
export class BlockStore {
  private readonly stored = new Map<string, Stored>();
  /** Rises whenever the store gains or loses an entry. */
  version = 0;

  /** How many notes have their blocks kept. */
  get size(): number {
    return this.stored.size;
  }

  get(
    file: VaultFile,
    metadata: NoteMetadata | undefined,
  ): readonly Candidate[] | undefined {
    const kept = this.stored.get(file.path);
    const isCurrent =
      kept !== undefined &&
      kept.metadata === metadata &&
      kept.mtime === file.mtime &&
      kept.size === file.size;
    return isCurrent ? kept.candidates : undefined;
  }

  set(
    file: VaultFile,
    metadata: NoteMetadata,
    candidates: readonly Candidate[],
  ): void {
    const { mtime, size } = file;
    this.stored.set(file.path, { metadata, mtime, size, candidates });
    this.version++;
  }

  delete(path: string): void {
    if (this.stored.delete(path)) {
      this.version++;
    }
  }

  /** Drop the notes `present` does not name: they left the vault, or are no longer read. */
  retain(present: ReadonlySet<string>): void {
    for (const path of this.stored.keys()) {
      if (!present.has(path)) {
        this.delete(path);
      }
    }
  }
}

const stores = new WeakMap<VaultIndex, BlockStore>();

export function blockStoreOf(vault: VaultIndex): BlockStore {
  let store = stores.get(vault);
  if (!store) {
    store = new BlockStore();
    stores.set(vault, store);
  }
  return store;
}
