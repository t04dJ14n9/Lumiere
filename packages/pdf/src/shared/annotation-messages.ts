/**
 * Host ↔ viewer messages about annotations: Lumiere's own kept in a file
 * beside the PDF (`annotation-store`), and the PDF written with them only
 * when the reader asks. Validation lives here so messages.ts stays under
 * the file size limit.
 */

export type AnnotationViewerMessage =
  /** The PDF with its annotations, to overwrite the open file (Save into This PDF). */
  | {
      type: "annotationSave";
      load: number;
      /** The viewer's number for this write; the result names it. */
      write: number;
      baseSha256: string;
      data: ArrayBuffer;
    }
  /** The annotation file could not be saved, or a copy could not be exported. */
  | { type: "annotationSaveFailed"; load: number; message: string }
  /** The PDF the host asked for to overwrite the open file could not be made. */
  | { type: "annotationWriteFailed"; load: number; message: string }
  /**
   * Lumiere's own annotations as the store file's text; null when there are
   * none. `sha256` names the bytes they were made on, whose file they go to.
   */
  | {
      type: "annotationStoreSave";
      load: number;
      sha256: string;
      /** The viewer's number for this save; `annotationStoreSaved` names it. */
      save: number;
      text: string | null;
    }
  /**
   * The viewer shows what `annotationStoreChanged` `revision` said the file
   * holds: its saves from here on were made with those annotations in view.
   */
  | {
      type: "annotationStoreShown";
      load: number;
      sha256: string;
      revision: number;
    }
  /** The PDF with its annotations, for a new file (Export Annotated Copy). */
  | { type: "annotationExport"; load: number; data: ArrayBuffer }
  /** An annotation that is part of the PDF changed: only saving into it keeps that. */
  | { type: "annotationEmbeddedEdit"; load: number };

export type AnnotationHostMessage =
  | {
      type: "annotationSaveResult";
      load: number;
      write: number;
      ok: true;
      sha256: string;
    }
  | {
      type: "annotationSaveResult";
      load: number;
      write: number;
      ok: false;
      reason: "conflict" | "error";
      message: string;
    }
  | { type: "annotationRetry"; load: number }
  /**
   * The host's answer to the viewer's `annotationStoreSave` number `save`,
   * sent exactly once for each: `kept` says it is in the file for `sha256`
   * (the viewer's base for the file is then exactly what that save sent), or
   * not (it failed or was refused: the base stays as it was). Either way the
   * viewer drops what it kept of that save.
   */
  | {
      type: "annotationStoreSaved";
      load: number;
      sha256: string;
      save: number;
      kept: boolean;
    }
  /**
   * Another editor of the same PDF saved Lumiere's annotations: the file kept
   * for `sha256` now holds `text` (null: no file). The viewer shows the same
   * and answers `annotationStoreShown` with the `revision`.
   */
  | {
      type: "annotationStoreChanged";
      load: number;
      sha256: string;
      revision: number;
      text: string | null;
    }
  /** Send the PDF with its annotations: to overwrite the open file, or for a copy. */
  | { type: "annotationWrite"; load: number; to: "pdf" | "copy" };

type Fields = Record<string, unknown>;

export const MAX_ANNOTATION_SAVE_BYTES = 512_000_000;
/** Stamps carry their images, so a store can be large; still far below a PDF. */
const MAX_ANNOTATION_STORE_LENGTH = 64_000_000;

/** One parser per annotation message from the viewer; each checks every field. */
export const ANNOTATION_VIEWER_PARSERS: Readonly<
  Record<string, (message: Fields) => AnnotationViewerMessage | undefined>
> = {
  annotationSave: parseAnnotationSave,
  annotationSaveFailed: (message) =>
    isLoad(message.load) &&
    typeof message.message === "string" &&
    message.message.length <= 2000
      ? {
          type: "annotationSaveFailed",
          load: message.load,
          message: message.message,
        }
      : undefined,
  annotationWriteFailed: (message) =>
    isLoad(message.load) &&
    typeof message.message === "string" &&
    message.message.length <= 2000
      ? {
          type: "annotationWriteFailed",
          load: message.load,
          message: message.message,
        }
      : undefined,
  annotationStoreSave: (message) =>
    isLoad(message.load) &&
    isSha256(message.sha256) &&
    isLoad(message.save) &&
    (message.text === null ||
      (typeof message.text === "string" &&
        message.text.length <= MAX_ANNOTATION_STORE_LENGTH))
      ? {
          type: "annotationStoreSave",
          load: message.load,
          sha256: message.sha256,
          save: message.save,
          text: message.text,
        }
      : undefined,
  annotationStoreShown: (message) =>
    isLoad(message.load) && isSha256(message.sha256) && isLoad(message.revision)
      ? {
          type: "annotationStoreShown",
          load: message.load,
          sha256: message.sha256,
          revision: message.revision,
        }
      : undefined,
  annotationExport: (message) => {
    const data = asStandaloneArrayBuffer(message.data);
    return isLoad(message.load) &&
      data &&
      data.byteLength <= MAX_ANNOTATION_SAVE_BYTES
      ? { type: "annotationExport", load: message.load, data }
      : undefined;
  },
  annotationEmbeddedEdit: (message) =>
    isLoad(message.load)
      ? { type: "annotationEmbeddedEdit", load: message.load }
      : undefined,
};

function parseAnnotationSave(
  message: Fields,
): AnnotationViewerMessage | undefined {
  if (
    !isLoad(message.load) ||
    !isLoad(message.write) ||
    typeof message.baseSha256 !== "string" ||
    message.baseSha256.length < 1 ||
    message.baseSha256.length > 128
  ) {
    return undefined;
  }
  const data = asStandaloneArrayBuffer(message.data);
  if (!data || data.byteLength > MAX_ANNOTATION_SAVE_BYTES) {
    return undefined;
  }
  return {
    type: "annotationSave",
    load: message.load,
    write: message.write,
    baseSha256: message.baseSha256,
    data,
  };
}

/** A load number: the host numbers loads 1, 2, 3… (see messages.ts); the viewer numbers its PDF writes so too. */
function isLoad(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

/** A SHA-256 as the host writes it: it names a file, so nothing else passes. */
function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
}

function asStandaloneArrayBuffer(value: unknown): ArrayBuffer | undefined {
  if (value instanceof ArrayBuffer) {
    return value;
  }
  if (!ArrayBuffer.isView(value)) {
    return undefined;
  }
  return value.buffer.slice(
    value.byteOffset,
    value.byteOffset + value.byteLength,
  ) as ArrayBuffer;
}

/** Whether a (parsed) viewer message is about annotations. */
export function isAnnotationViewerMessage<T extends { type: string }>(
  message: T,
): message is Extract<T, AnnotationViewerMessage> {
  return Object.hasOwn(ANNOTATION_VIEWER_PARSERS, message.type);
}
