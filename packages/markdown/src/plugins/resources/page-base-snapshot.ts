import type { BaseNoteEntry, Resource } from "./api";

/** A reply that carries the panel's base snapshot (`BaseSnapshotReply`). */
interface SnapshotReply {
  snapshot: number;
  entries?: BaseNoteEntry[];
  changed?: BaseNoteEntry[];
}

/**
 * The page's copy of its panel's base snapshot (`BaseSnapshots` on the
 * host). Each base load says which version it holds; the reply carries the
 * whole snapshot, the entries that changed since, or nothing, and `take`
 * hands the embed every entry either way.
 */
export class PageBaseSnapshot {
  private version?: number;
  private entries: BaseNoteEntry[] = [];

  /** The version to tell the host this page holds. */
  get have(): number | undefined {
    return this.version;
  }

  take(resource: Resource): Resource {
    if (resource.kind !== "base" || resource.snapshot === undefined) {
      return resource;
    }
    const { snapshot, changed, entries, ...rest } = resource;
    return {
      ...rest,
      entries: this.entriesAfter({
        snapshot,
        ...(entries && { entries }),
        ...(changed && { changed }),
      }),
    };
  }

  /** Every entry, once `reply` is applied to the copy the page holds. */
  entriesAfter(reply: SnapshotReply): BaseNoteEntry[] {
    const { snapshot, entries, changed } = reply;
    if (this.version !== undefined && snapshot < this.version) {
      // A reply that left before a newer one came: what the page holds is
      // newer than any change it could carry.
      return this.entries;
    }
    if (entries) {
      this.entries = entries;
    } else if (changed) {
      const byPath = new Map(changed.map((entry) => [entry.path, entry]));
      this.entries = this.entries.map(
        (entry) => byPath.get(entry.path) ?? entry,
      );
    }
    this.version = snapshot;
    return this.entries;
  }
}
