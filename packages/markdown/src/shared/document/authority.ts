import { rebaseUpdates, type Update } from "@codemirror/collab";
import { ChangeSet, type Text } from "@codemirror/state";
import type { SourceEdit } from "../host/documents";
import { editorChanges } from "./native-edits";
import { difference, textDocument, type WireUpdate } from "./wire";

export interface Prepared {
  updates: readonly Update[];
  changes: ChangeSet;
  text: Text;
}

/** VS Code's own change ranges for a host rewrite, with the line-break style. */
export interface NativeEdits {
  edits: readonly SourceEdit[];
  eol: "\n" | "\r\n";
}

/** How `record` took a host text: a panel's own edit, VS Code's ranges, or a diff. */
export type RecordPath = "expected" | "native" | "diff" | "unchanged";

/** Revisions compacted in batches of this many, so the log is not shifted per edit. */
const COMPACT_BATCH = 64;

// A revision log for transport, not a second undo stack. VS Code owns history.
// Keep the log only while at least one view of this document is open, and
// drop a revision once every view has acknowledged it.
export class Authority {
  doc: Text;
  private readonly history: Update[] = [];
  /** The revision `history[0]` moves the document from: `version - base` indexes it. */
  private base = 0;
  constructor(text: string) {
    this.doc = textDocument(text);
  }
  get version(): number {
    return this.base + this.history.length;
  }

  since(version: number): WireUpdate[] {
    this.validateVersion(version);
    return this.history.slice(version - this.base).map((update) => ({
      clientID: update.clientID,
      changes: update.changes.toJSON() as unknown[],
    }));
  }

  /** Forget the revisions before `floor`, which every view has acknowledged. */
  compact(floor: number): void {
    const drop = Math.min(floor, this.version) - this.base;
    if (drop >= COMPACT_BATCH) {
      this.history.splice(0, drop);
      this.base += drop;
    }
  }

  /** Map delayed navigation against the same revision log used for edits. */
  mapOffsets(version: number, offsets: readonly number[]): readonly number[] {
    this.validateVersion(version);
    const history = this.history.slice(version - this.base);
    const length = history[0]?.changes.length ?? this.doc.length;
    if (
      offsets.some((at) => !Number.isSafeInteger(at) || at < 0 || at > length)
    ) {
      throw new Error("Position does not match its document revision.");
    }
    return offsets.map((offset) => {
      let at = offset;
      for (const update of history) {
        at = update.changes.mapPos(at, 1);
      }
      return at;
    });
  }

  prepare(
    version: number,
    changes: unknown[],
    clientID: string,
  ): Prepared | undefined {
    this.validateVersion(version);
    const history = this.history.slice(version - this.base);
    let length = history[0]?.changes.length ?? this.doc.length;
    const received = changes.map((json) => {
      const change = ChangeSet.fromJSON(json);
      if (change.length !== length) {
        throw new Error("Edit does not match its document revision.");
      }
      length = change.newLength;
      return { clientID, changes: change };
    });
    const updates = rebaseUpdates(received, history);
    if (!updates.length) {
      return undefined;
    } // A retried, already confirmed batch.
    let combined = ChangeSet.empty(this.doc.length);
    for (const update of updates) {
      combined = combined.compose(update.changes);
    }
    return { updates, changes: combined, text: combined.apply(this.doc) };
  }

  /**
   * Take the host's text (or the `Text` already built from it) as current.
   * A panel's own edit is recorded as it was sent. Otherwise VS Code's ranges
   * are used when they reproduce the host's text; a reload or a range that
   * does not fit falls back to a diff. The new `Text` shares every unchanged
   * part with its predecessor, so the texts undo checkpoints keep cost only
   * what changed, and comparing two of them skips the rest.
   */
  record(
    text: string | Text,
    expected?: Prepared,
    native?: NativeEdits,
  ): RecordPath {
    const next = typeof text === "string" ? textDocument(text) : text;
    if (expected && next.eq(expected.text)) {
      this.history.push(...expected.updates);
      this.doc = expected.text;
      return "expected";
    }
    if (next.eq(this.doc)) {
      return "unchanged";
    }
    const exact = native && this.fromNative(native, next);
    if (exact) {
      this.history.push({ clientID: "host", changes: exact.changes });
      this.doc = exact.text;
      return "native";
    }
    const changes = difference(this.doc.toString(), next.toString());
    this.history.push({ clientID: "host", changes });
    this.doc = changes.apply(this.doc);
    return "diff";
  }

  private fromNative(
    native: NativeEdits,
    next: Text,
  ): { changes: ChangeSet; text: Text } | undefined {
    const changes = editorChanges(this.doc, native.edits, native.eol);
    if (!changes) {
      return undefined;
    }
    const text = changes.apply(this.doc);
    return text.eq(next) ? { changes, text } : undefined;
  }

  private validateVersion(version: number): void {
    if (
      !Number.isSafeInteger(version) ||
      version < this.base ||
      version > this.version
    ) {
      throw new Error("Unknown document revision.");
    }
  }
}
