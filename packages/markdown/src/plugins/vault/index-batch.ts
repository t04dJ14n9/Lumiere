import type { VaultChange } from "./api";

interface IndexBatchOptions {
  resolve(sources: Iterable<string>): void;
  /** Whether a source noted earlier in the batch is still a parsed note. */
  has(source: string): boolean;
  report(change: VaultChange): void;
}

/**
 * Holds the link resolution and change events of many file changes until all
 * are made: per file, a hub note's links would be resolved once for each.
 */
export class IndexBatch {
  private pending: { sources: Set<string>; changes: VaultChange[] } | undefined;

  constructor(private readonly options: IndexBatchOptions) {}

  run(apply: () => void): void {
    if (this.pending) {
      apply();
      return;
    }
    const pending = {
      sources: new Set<string>(),
      changes: [] as VaultChange[],
    };
    this.pending = pending;
    try {
      apply();
    } finally {
      this.pending = undefined;
      this.options.resolve(
        [...pending.sources].filter((source) => this.options.has(source)),
      );
      for (const change of pending.changes) {
        this.options.report(change);
      }
    }
  }

  resolve(sources: ReadonlySet<string>): void {
    if (!this.pending) {
      this.options.resolve(sources);
      return;
    }
    for (const source of sources) {
      this.pending.sources.add(source);
    }
  }

  /** Whether `change` waits for the batch to end. */
  holds(change: VaultChange): boolean {
    this.pending?.changes.push(change);
    return this.pending !== undefined;
  }
}
