import { t } from "@workshop/l10n";
import {
  validIds,
  MAX_ANNOTATION_STORE_LENGTH,
} from "../shared/annotation-messages";
import { annotationKey } from "@embedpdf/engine-core/public";
import type { AnnotationRef } from "@embedpdf/react/annotation";
import {
  annotationEntries,
  annotationTransfer,
} from "../shared/annotation-merge";

let lastSave = 0;

type Change = "create" | "update" | "delete";
type Edit = { type: Change; save?: number; id?: string };

/** Engine refs belong to this document only. Remember their file IDs even after deletion. */
export class AnnotationEdits {
  private readonly ids = new Map<string, string>();
  private readonly local = new Map<string, Edit>();
  private present = new Map<string, string>();
  private pending:
    | { save: number; sha256: string; revision: number; queued: boolean }
    | undefined;

  // Wait for the result before deciding which local edits the next save needs.
  queueBehindPending(sha256: string): boolean {
    if (this.pending?.sha256 !== sha256) {
      return false;
    }
    this.pending.queued = true;
    return true;
  }

  record(key: string, type: Change): void {
    const id = this.ids.get(key);
    this.local.set(key, { type, ...(id ? { id } : {}) });
  }

  // Snapshot the edit objects before an asynchronous export. A later commit for
  // the same ref replaces its object and belongs to a subsequent save.
  snapshot() {
    return new Map(this.local);
  }

  get awaiting(): number {
    return [...this.local.values()].filter((edit) => edit.save !== undefined)
      .length;
  }

  // Import identifies restored marks even if the opening export misses a deletion.
  rememberImport(
    text: string,
    refs: readonly { from: AnnotationRef; to: AnnotationRef }[],
  ): void {
    const imported = new Map(
      refs.map(({ from, to }) => [annotationKey(from), annotationKey(to)]),
    );
    for (const [id, entry] of annotationEntries(text) ?? []) {
      const key = imported.get(annotationKey(entry.ref as AnnotationRef));
      if (key) {
        this.ids.set(key, id);
        this.present.set(key, entry.content);
      }
    }
  }

  observe(text: string | null, resync?: Map<string, Edit>): void {
    const shown = new Map<string, string>();
    for (const [id, entry] of annotationEntries(text ?? undefined) ?? []) {
      const key = annotationKey(entry.ref as AnnotationRef);
      shown.set(key, entry.content);
      if (
        resync &&
        (this.present.get(key) !== entry.content ||
          resync.get(key)?.type === "delete")
      ) {
        this.historyEdit(key, "update", resync);
      }
      this.ids.set(key, id);
    }
    if (resync) {
      for (const key of this.present.keys()) {
        if (!shown.has(key)) {
          this.historyEdit(key, "delete", resync);
        }
      }
    }
    this.present = shown;
  }

  confirmsSnapshot(
    save: number | undefined,
    revision: number,
    text: string | undefined,
  ): boolean {
    if (
      !this.pending ||
      this.pending.save !== save ||
      this.pending.revision !== revision
    ) {
      return false;
    }
    const entries = annotationEntries(text);
    return (
      entries?.size === this.present.size &&
      [...this.present].every(
        ([key, content]) =>
          entries.get(this.ids.get(key)!)?.content === content,
      )
    );
  }

  private historyEdit(
    key: string,
    type: Change,
    batch: Map<string, Edit>,
  ): void {
    if (this.local.get(key) !== batch.get(key)) {
      return;
    }
    this.record(key, type);
    batch.set(key, this.local.get(key)!);
  }

  protects(id: string, key?: string): boolean {
    if (key && this.local.has(key)) {
      return true;
    }
    for (const [ref, edit] of this.local) {
      if (edit.id === id || this.ids.get(ref) === id) {
        return true;
      }
    }
    return false;
  }

  prepare(
    text: string | null,
    batch: ReadonlyMap<string, Edit>,
    state: { migrating: boolean; sha256: string; revision: number },
  ) {
    const save = ++lastSave;
    const { additions, deletions } = this.editedIds(batch);
    const transfer = state.migrating
      ? text
      : annotationTransfer(text, additions);
    if (
      (transfer?.length ?? 0) > MAX_ANNOTATION_STORE_LENGTH ||
      !validIds(additions) ||
      !validIds(deletions)
    ) {
      throw new Error(t("The annotation file exceeds the save size limit."));
    }
    for (const edit of batch.values()) {
      edit.save ??= save;
    }
    this.pending = {
      save,
      sha256: state.sha256,
      revision: state.revision,
      queued: false,
    };
    return {
      save,
      text: transfer,
      upsert: additions,
      remove: deletions,
      ...(state.migrating ? { migrate: true as const } : {}),
    };
  }

  private editedIds(batch: ReadonlyMap<string, Edit>) {
    const upsert = new Set<string>();
    const remove = new Set<string>();
    for (const [key, edit] of batch) {
      if (edit.save !== undefined) {
        continue;
      }
      const id = this.ids.get(key);
      const removed = edit.type === "delete" ? (edit.id ?? id) : edit.id;
      if (removed && (edit.type === "delete" || removed !== id)) {
        remove.add(removed);
      }
      if (id && edit.type !== "delete" && this.present.has(key)) {
        upsert.add(id);
      }
    }
    return { additions: [...upsert], deletions: [...remove] };
  }

  settle(save: number, kept: boolean): boolean {
    for (const [key, edit] of this.local) {
      if (edit.save !== save) {
        continue;
      }
      if (kept) {
        this.local.delete(key);
      } else {
        delete edit.save;
      }
    }
    if (this.pending?.save !== save) {
      return false;
    }
    const { queued } = this.pending;
    this.pending = undefined;
    return queued;
  }
}
