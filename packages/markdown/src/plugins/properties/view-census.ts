import type { Disposer } from "@workshop/core";
import { PropertyCensus } from "../../markdown/properties/census";
import { isMarkdownPath } from "../../shared/vault-path";
import { versionStamp } from "../../shared/version-stamp";
import type { VaultIndex } from "../vault/api";
import { countedNotes } from "./view-notes";

/**
 * A vault's property census, kept current from the index's change events.
 * Changed paths are only collected as they come; `catchUp` applies them when
 * the index's `paths` or `properties` counter moved. Typing in a note's body
 * moves neither, so a pause in typing costs no walk over the vault and no
 * note's properties are read again.
 */
export class IndexCensus {
  census = new PropertyCensus();
  private readonly changed = new Set<string>();
  /** The `paths` and `properties` counters the census was last brought to. */
  private paths: string | undefined;
  private properties: string | undefined;
  private readonly stopListening: Disposer;

  constructor(readonly index: VaultIndex) {
    this.stopListening = index.onDidChange((change) => {
      this.changed.add(change.path);
      if (change.type === "rename") {
        this.changed.add(change.oldPath);
      }
    });
    this.rebuild();
  }

  /** Apply what changed since the last call; false when nothing did. */
  catchUp(): boolean {
    const paths = versionStamp(this.index, "paths");
    const properties = versionStamp(this.index, "properties");
    // Files appearing, going or changing exclusion can come without a change
    // event for each (a settings change re-excludes many), so a new `paths`
    // counter rebuilds; properties alone are applied per changed note. An
    // index without counters (a test double) rebuilds every time.
    if (paths === undefined || paths !== this.paths) {
      this.rebuild();
      return true;
    }
    if (properties === this.properties) {
      this.changed.clear();
      return false;
    }
    for (const path of this.changed) {
      this.record(path);
    }
    this.changed.clear();
    this.properties = properties;
    return true;
  }

  dispose(): void {
    void this.stopListening();
    this.changed.clear();
  }

  private rebuild(): void {
    this.changed.clear();
    this.census = new PropertyCensus();
    this.paths = versionStamp(this.index, "paths");
    this.properties = versionStamp(this.index, "properties");
    for (const file of countedNotes(this.index)) {
      this.census.set(file.path, this.index.metadata(file.path)?.frontmatter);
    }
  }

  private record(path: string): void {
    const file = this.index.file(path);
    if (!file || file.excluded || !isMarkdownPath(file.path)) {
      this.census.forget(path);
      return;
    }
    this.census.set(path, this.index.metadata(path)?.frontmatter);
  }
}
