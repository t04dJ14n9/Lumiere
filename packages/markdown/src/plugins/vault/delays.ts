/** How long the indexer waits, in milliseconds. */
export interface IndexerDelays {
  /** Before a changed file list is written: at most one write per interval. */
  save: number;
  /** The same for a note that was only edited; `save` when left out. */
  editSave?: number;
  /** After typing in an open note, before it is indexed again. */
  overlay: number;
  /** For a cold file-system scan before the editor opens regardless. */
  ready?: number;
}

/**
 * Obsidian updates unresolved link chrome near-instantly; 300 ms left new
 * `[[Missing]]` looking resolved. 50 ms still coalesces keystrokes.
 */
export const OVERLAY_DELAY_MS = 50;

/**
 * Maximum time `ready` waits for a cold vault file-system scan before letting
 * the editor open while indexing continues in the background.
 */
export const INITIAL_READY_BUDGET_MS = 500;

/**
 * A write lists every file of the vault (DESIGN §12.2), so a note that was only
 * edited waits longer. Losing that write costs one parse at the next start.
 */
export const DEFAULT_DELAYS: IndexerDelays = {
  save: 2_000,
  editSave: 30_000,
  overlay: OVERLAY_DELAY_MS,
};
