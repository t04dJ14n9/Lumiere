import { annotationKey } from "@embedpdf/engine-core/public";
import { t } from "@workshop/l10n";
import type {
  Annotation,
  AnnotationRef,
  AnnotationCapability,
} from "@embedpdf/react/annotation";
import type { DocumentsCapability } from "@embedpdf/react/runtime";
import type { AnnotationOwnership } from "../shared/annotation-ownership";
import { MAX_ANNOTATION_SAVE_BYTES } from "../shared/annotation-messages";
import {
  keepOwned,
  isOwnedAnnotation,
  parseAnnotations,
  serializeAnnotations,
} from "../shared/annotation-store";

/** What bringing back Lumiere's annotations from the store file did. */
export type Restored =
  | { kind: "unreadable" }
  | {
      kind: "restored";
      annotations: readonly Annotation[];
      /** Annotations, or parts of them, the file held that could not be restored. */
      lost: number;
    };

/**
 * Put the annotations of the store file's text into the open document. They
 * go in as one write named `opId`, whose events say they came from the file;
 * the write is not in the undo history, so Undo cannot remove them.
 */
export async function restoreStoredAnnotations(
  annotation: AnnotationCapability,
  text: string,
  opId: string,
): Promise<Restored> {
  const stored = await parseAnnotations(text);
  if (!stored) {
    return { kind: "unreadable" };
  }
  const result = await annotation.import(stored.bundle, {
    pages: stored.pages,
    opId,
  });
  // A name the page already has was restored by an earlier import: nothing lost.
  const dropped = result.dropped.filter(
    (drop) => drop.reason !== "name-conflict",
  );
  return {
    kind: "restored",
    annotations: result.annotations,
    lost: stored.skipped + dropped.length,
  };
}

/** Lumiere's annotations as the store file's text, or null when there are none. */
export async function exportStoreText(
  annotation: AnnotationCapability,
  ownership: Pick<AnnotationOwnership, "isOwn">,
): Promise<string | null> {
  const isOwn = (ref: AnnotationRef) => ownership.isOwn(annotationKey(ref));
  const bundle = await exportOwned(annotation, isOwn);
  return serializeAnnotations(keepOwned(bundle, isOwn)) ?? null;
}

async function exportOwned(
  annotation: AnnotationCapability,
  isOwn: (ref: AnnotationRef) => boolean,
) {
  if (annotation.getStatus() !== "ready") {
    return annotation.export();
  }
  const marks = annotation.list();
  const refs = marks
    .filter((mark) => isOwnedAnnotation(mark, isOwn))
    .map((mark) => mark.ref);
  if (refs.length === marks.length) {
    return annotation.export();
  }
  // Export waits for pending edits. A predicted deletion can roll back, or a
  // requested ref can disappear. In that case take the settled engine state.
  try {
    const bundle = await annotation.export({ refs });
    if (annotation.list() === marks && annotation.getStatus() === "ready") {
      return bundle;
    }
  } catch {
    // A projected ref can already be gone in PDFium. The full export needs
    // no refs and still reports an engine or permission failure to the host.
  }
  return annotation.export();
}

/**
 * The PDF with every annotation shown, Lumiere's and its own. Incremental
 * (EmbedPDF's default): the original bytes stay as they were and the changes
 * are appended, so a signed PDF stays valid.
 */
export async function downloadPdf(
  documents: DocumentsCapability,
): Promise<ArrayBuffer> {
  const bytes = await documents.download();
  if (bytes.byteLength > MAX_ANNOTATION_SAVE_BYTES) {
    throw new Error(
      t(
        "The annotated PDF exceeds the {0} MB export limit.",
        MAX_ANNOTATION_SAVE_BYTES / 1_000_000,
      ),
    );
  }
  return standaloneBuffer(bytes);
}

/** The bytes as an ArrayBuffer of their own, which the host's message check requires. */
function standaloneBuffer(bytes: Uint8Array): ArrayBuffer {
  const { buffer, byteOffset, byteLength } = bytes;
  return buffer instanceof ArrayBuffer &&
    byteOffset === 0 &&
    byteLength === buffer.byteLength
    ? buffer
    : new Uint8Array(bytes).buffer;
}
