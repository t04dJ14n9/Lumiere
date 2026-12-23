import { annotationKey } from "@embedpdf/engine-core/public";
import type {
  AnnotationCapability,
  AnnotationRef,
} from "@embedpdf/react/annotation";
import {
  annotationEntries,
  annotationTransfer,
} from "../shared/annotation-merge";
import type { AnnotationOwnership } from "../shared/annotation-ownership";
import {
  exportStoreText,
  restoreStoredAnnotations,
} from "./annotation-persist";

interface IncomingFile {
  deleting?: Set<string>;
  protects: (id: string, key?: string) => boolean;
  next: string | undefined;
  /** Called when marks were deleted here because the file no longer has them so. */
  removed?: () => void;
}

type Entries = NonNullable<ReturnType<typeof annotationEntries>>;

/** Reconcile with the host. Local edits stay visible until their numbered save settles. */
export async function showStoreFile(
  annotation: AnnotationCapability,
  ownership: AnnotationOwnership,
  file: IncomingFile,
  opId: string,
): Promise<number | undefined> {
  const after = annotationEntries(file.next);
  const shown = annotationEntries(
    (await exportStoreText(annotation, ownership)) ?? undefined,
  );
  if (!after) {
    return undefined;
  }
  if (!shown) {
    return 0;
  }
  const refused = await removeOutdated(annotation, file, shown, after);
  if (
    file.next === undefined ||
    [...after].every(
      ([id, entry]) =>
        shown.get(id)?.content === entry.content || file.protects(id),
    )
  ) {
    return refused;
  }
  // Those still shown are dropped as name conflicts: only what is missing comes in.
  const allowed = [...after.keys()].filter((id) => !file.protects(id));
  const next =
    allowed.length === after.size
      ? file.next
      : annotationTransfer(file.next, allowed, false);
  if (!next) {
    return refused;
  }
  const restored = await restoreStoredAnnotations(annotation, next, opId);
  if (restored.kind !== "restored") {
    return 0;
  }
  ownership.imported(
    restored.annotations.map((found) => annotationKey(found.ref)),
  );
  return refused + restored.lost;
}

async function removeOutdated(
  annotation: AnnotationCapability,
  file: IncomingFile,
  shown: Entries,
  after: Entries,
): Promise<number> {
  let refused = 0;
  let deleted = 0;
  for (const [id, entry] of shown) {
    const untouched = !file.protects(
      id,
      annotationKey(entry.ref as AnnotationRef),
    );
    const theirs = after.get(id)?.content;
    if (untouched && theirs !== entry.content) {
      // Deleting it with its popup and replies; one of those may be gone already.
      if (
        await deleteShown(annotation, entry.ref as AnnotationRef, file.deleting)
      ) {
        deleted++;
      } else {
        refused++;
      }
    }
  }
  if (deleted > 0) {
    file.removed?.();
  }
  return refused;
}

async function deleteShown(
  annotation: AnnotationCapability,
  ref: AnnotationRef,
  deleting: Set<string> | undefined,
): Promise<boolean> {
  const key = annotationKey(ref);
  deleting?.add(key);
  try {
    await annotation.delete(ref);
    return true;
  } catch {
    return false;
  } finally {
    deleting?.delete(key);
  }
}
