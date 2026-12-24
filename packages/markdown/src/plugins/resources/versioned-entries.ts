import type { BaseNoteEntry } from "./api";

interface Built {
  version: number;
  entries: BaseNoteEntry[];
  byPath: Map<string, BaseNoteEntry>;
  /** The entries that changed from the version before, when it had the same files. */
  delta?: { from: number; changed: BaseNoteEntry[] };
}

/**
 * A list of base entries with a version that rises when it changes, and what
 * to send a page that holds one of its versions (`PageBaseSnapshot`).
 */
export class VersionedEntries {
  private built?: Built;
  private isStale = true;
  private version = 0;
  constructor(private readonly build: () => BaseNoteEntry[]) {}

  /** What it is built from changed: build again when next asked. */
  invalidate(): void {
    this.isStale = true;
  }

  /** Nothing when the page holds this version, else what brings it there. */
  reply(have: number | undefined): {
    snapshot: number;
    entries?: BaseNoteEntry[];
    changed?: BaseNoteEntry[];
  } {
    const built = this.current();
    if (have === built.version) {
      return { snapshot: built.version };
    }
    if (built.delta && have === built.delta.from) {
      return { snapshot: built.version, changed: built.delta.changed };
    }
    return { snapshot: built.version, entries: built.entries };
  }

  entry(path: string): BaseNoteEntry | undefined {
    return this.current().byPath.get(path);
  }

  private current(): Built {
    if (this.built && !this.isStale) {
      return this.built;
    }
    this.isStale = false;
    const entries = this.build();
    const previous = this.built;
    const changed = previous && changedEntries(previous.entries, entries);
    if (previous && changed?.length === 0) {
      return previous;
    }
    this.built = {
      version: ++this.version,
      entries,
      byPath: new Map(entries.map((entry) => [entry.path, entry])),
      ...(previous &&
        changed && { delta: { from: previous.version, changed } }),
    };
    return this.built;
  }
}

/**
 * The entries of `next` that differ from `previous`, or undefined when the
 * two do not list the same files in the same order (one was added, removed
 * or renamed): the page then needs every entry again. Entries are plain JSON
 * values, so their text compares them.
 */
function changedEntries(
  previous: readonly BaseNoteEntry[],
  next: readonly BaseNoteEntry[],
): BaseNoteEntry[] | undefined {
  if (previous.length !== next.length) {
    return undefined;
  }
  const changed: BaseNoteEntry[] = [];
  for (let index = 0; index < next.length; index++) {
    const before = previous[index]!;
    const after = next[index]!;
    if (before.path !== after.path) {
      return undefined;
    }
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      changed.push(after);
    }
  }
  return changed;
}
