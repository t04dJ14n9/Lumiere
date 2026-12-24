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
  /**
   * The marks each unanswered save was made from, by its number; none for a
   * save made before the last file that was put into the engine.
   */
  private readonly sentMarks = new Map<number, ReadonlyMap<string, string>>();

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

  /** What a mark is called in the annotation file, once it has been exported. */
  idOf(key: string): string | undefined {
    return this.ids.get(key);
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

  /**
   * Whether the file that answers `save` shows nothing new: it holds the marks
   * of one of the unanswered saves (a write takes some of them, so it may be
   * older than the last export).
   */
  confirmsSnapshot(
    save: number | undefined,
    text: string | undefined,
  ): boolean {
    if (save === undefined || !this.sentMarks.has(save)) {
      return false;
    }
    const entries = annotationEntries(text);
    return [...this.sentMarks.values()].some(
      (marks) =>
        entries?.size === marks.size &&
        [...marks].every(
          ([key, content]) =>
            entries.get(this.ids.get(key)!)?.content === content,
        ),
    );
  }

  /** A file is about to change what the engine shows. */
  forgetSentMarks(): void {
    this.sentMarks.clear();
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

  /**
   * The next save: the edits no earlier save took. It assumes a file that
   * holds what this page sent before it (the host writes saves in the order
   * they were sent); annotations are sent whole, so one refused meanwhile
   * only leaves its own out until they are sent again.
   */
  prepare(text: string | null, batch: ReadonlyMap<string, Edit>) {
    const save = ++lastSave;
    const { additions, deletions } = this.editedIds(batch);
    const transfer = annotationTransfer(text, additions);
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
    this.sentMarks.set(save, this.present);
    return {
      save,
      text: transfer,
      upsert: additions,
      remove: deletions,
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

  /** The host's answer to `save`: not kept, its edits go with the next one. */
  settle(save: number, kept: boolean): void {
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
    this.sentMarks.delete(save);
  }
}
