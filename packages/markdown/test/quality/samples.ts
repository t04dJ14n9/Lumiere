/**
 * Timing checks judge the median of several runs, so one run that a busy
 * machine slowed cannot fail a check, and the budgets stay as tight as they
 * are. Counts, bytes and pixels are exact and are measured once.
 */

/** How many times a timing check measures. Odd, so the median is a run. */
export const TIMING_RUNS = 5;

/** The middle value; for an even count, the mean of the middle two. */
export function median(values: readonly number[]): number {
  if (values.length === 0) {
    throw new Error("median of no values");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle]!;
  }
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Each key's median over `runs`, each key on its own. */
export function medians<Key extends string>(
  runs: readonly Record<Key, number>[],
): Record<Key, number> {
  const keys = Object.keys(runs[0] ?? {}) as Key[];
  return Object.fromEntries(
    keys.map((key) => [key, median(runs.map((run) => run[key]))]),
  ) as Record<Key, number>;
}

/** Run `measure` TIMING_RUNS times, one after another; returns every run. */
export async function sample<Run>(measure: () => Promise<Run>): Promise<Run[]> {
  const runs: Run[] = [];
  for (let run = 0; run < TIMING_RUNS; run++) {
    runs.push(await measure());
  }
  return runs;
}
