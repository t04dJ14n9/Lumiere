import type { NoteMetadata } from "../../markdown/metadata";
import type { VaultFile, VaultIndex } from "../vault/api";
import type { Candidate } from "./candidates";

/**
 * How many notes keep every block read for `[[^^`: about 5 KB each (measured
 * on notes of a dozen blocks), so this bounds the store near 100 MB. Notes past it offer the blocks that have
 * an id, as a note that was not read yet does.
 */
export const MAX_BLOCK_NOTES = 20_000;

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
 * go stale.
 */
export class BlockStore {
  private readonly stored = new Map<string, Stored>();
  /** Rises whenever the store gains or loses an entry. */
  version = 0;

  constructor(private readonly limit = MAX_BLOCK_NOTES) {}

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

  /**
   * The notes of `files` worth reading now: those that have an entry to
   * replace, and as many others as the store has room for.
   */
  withRoom(files: readonly VaultFile[]): VaultFile[] {
    let room = this.limit - this.stored.size;
    return files.filter((file) => this.stored.has(file.path) || room-- > 0);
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
