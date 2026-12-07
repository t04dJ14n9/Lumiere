/**
 * How many hops a local graph reaches: Obsidian's Depth slider, which starts
 * at 1 and goes to 5 (recalled from Obsidian 1.15, not measured; PARITY.md).
 */
export const MIN_DEPTH = 1;
export const MAX_DEPTH = 5;
export const DEFAULT_DEPTH = 1;

/** A whole number of hops in range; anything that is not a number is the default. */
export function clampDepth(depth: unknown): number {
  if (typeof depth !== "number" || !Number.isFinite(depth)) {
    return DEFAULT_DEPTH;
  }
  return Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, Math.floor(depth)));
}
