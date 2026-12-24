/**
 * Host ↔ viewer messages about annotations: VSCodian's own kept in a file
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
   * VSCodian's own annotations as the store file's text; null when there are
   * none. `sha256` names the bytes they were made on, whose file they go to.
   */
  | {
      type: "annotationStoreSave";
      load: number;
      sha256: string;
      save: number;
      upsert: string[];
      remove: string[];
      text: string | null;
    }
  /**
   * A note still being typed for the annotation `id` of the file kept for
   * `sha256`; null when there is nothing to keep any more. The host writes it
   * only if the page goes before a save with that annotation arrives.
   */
  | {
      type: "annotationNoteDraft";
      load: number;
      sha256: string;
      id: string;
      text: string | null;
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
   * Another editor of the same PDF saved VSCodian's annotations: the file kept
   * for `sha256` now holds `text` (null: no file). The viewer shows the same
   * and retires the numbered edits when this is its own save.
   */
  | {
      type: "annotationStoreChanged";
      load: number;
      sha256: string;
      revision: number;
      save?: number;
      text: string | null;
    }
  | {
      type: "annotationStoreFailed";
      load: number;
      sha256: string;
      save: number;
    }
  /** Send the PDF with its annotations: to overwrite the open file, or for a copy. */
  | { type: "annotationWrite"; load: number; to: "pdf" | "copy" };

type Fields = Record<string, unknown>;

export const MAX_ANNOTATION_SAVE_BYTES = 512_000_000;
/** Stamps carry their images, so a store can be large; still far below a PDF. */
export const MAX_ANNOTATION_STORE_LENGTH = 64_000_000;

/** One parser per annotation message from the viewer; each checks every field. */
export const ANNOTATION_VIEWER_PARSERS: {
  readonly [K in AnnotationViewerMessage["type"]]: (
    message: Fields,
  ) => AnnotationViewerMessage | undefined;
} = {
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
    validIds(message.upsert) &&
    validIds(message.remove) &&
    (message.text === null ||
      (typeof message.text === "string" &&
        message.text.length <= MAX_ANNOTATION_STORE_LENGTH))
      ? {
          type: "annotationStoreSave",
          load: message.load,
          sha256: message.sha256,
          text: message.text,
          save: message.save,
          upsert: message.upsert,
          remove: message.remove,
        }
      : undefined,
  annotationNoteDraft: (message) => {
    const { load, sha256, id, text } = message;
    return isLoad(load) &&
      isSha256(sha256) &&
      validIds([id]) &&
      (text === null ||
        (typeof text === "string" &&
          text.length <= MAX_ANNOTATION_STORE_LENGTH))
      ? {
          type: "annotationNoteDraft",
          load,
          sha256,
          id: id as string,
          text,
        }
      : undefined;
  },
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

/**
 * One parser per annotation message from the host, as the viewer receives it.
 * A load number is a count here, not an `isLoad`: the host numbers its loads
 * from 1 and says 0 before the first, and the viewer compares it with its own.
 */
export const ANNOTATION_HOST_PARSERS: {
  readonly [K in AnnotationHostMessage["type"]]: (
    message: Fields,
  ) => AnnotationHostMessage | undefined;
} = {
  annotationSaveResult: parseSaveResult,
  annotationRetry: (message) =>
    isCount(message.load)
      ? { type: "annotationRetry", load: message.load }
      : undefined,
  annotationStoreChanged: parseStoreChanged,
  annotationStoreFailed: parseStoreFailed,
  annotationWrite: (message) =>
    isCount(message.load) && (message.to === "pdf" || message.to === "copy")
      ? { type: "annotationWrite", load: message.load, to: message.to }
      : undefined,
};

function parseSaveResult(message: Fields): AnnotationHostMessage | undefined {
  const { load, write, ok } = message;
  if (!isCount(load) || !isCount(write)) {
    return undefined;
  }
  if (ok === true) {
    return isSha256(message.sha256)
      ? {
          type: "annotationSaveResult",
          load,
          write,
          ok,
          sha256: message.sha256,
        }
      : undefined;
  }
  const { reason, message: text } = message;
  return ok === false &&
    (reason === "conflict" || reason === "error") &&
    typeof text === "string"
    ? {
        type: "annotationSaveResult",
        load,
        write,
        ok,
        reason,
        message: text,
      }
    : undefined;
}

type StoreChanged = Extract<
  AnnotationHostMessage,
  { type: "annotationStoreChanged" }
>;
type StoreFailed = Extract<
  AnnotationHostMessage,
  { type: "annotationStoreFailed" }
>;

/** The two store replies share their checks with `validStoreReply`. */
function parseStoreChanged(message: Fields): StoreChanged | undefined {
  const reply = { ...message, type: "annotationStoreChanged" } as StoreChanged;
  if (!validStoreReply(reply)) {
    return undefined;
  }
  const { load, sha256, revision, save, text } = reply;
  return {
    type: "annotationStoreChanged",
    load,
    sha256,
    revision,
    ...(save === undefined ? {} : { save }),
    text,
  };
}

function parseStoreFailed(message: Fields): StoreFailed | undefined {
  const reply = { ...message, type: "annotationStoreFailed" } as StoreFailed;
  if (!validStoreReply(reply)) {
    return undefined;
  }
  const { load, sha256, save } = reply;
  return { type: "annotationStoreFailed", load, sha256, save };
}

export function validIds(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length <= 100000 &&
    ids.every(
      (id) =>
        typeof id === "string" &&
        id.length > 0 &&
        id.length <= MAX_ANNOTATION_STORE_LENGTH,
    )
  );
}

/** Validate updates before handing file contents or acknowledgements to a session. */
export function validStoreReply(
  message: Extract<
    AnnotationHostMessage,
    { type: "annotationStoreChanged" | "annotationStoreFailed" }
  >,
): boolean {
  if (!isLoad(message.load) || !isSha256(message.sha256)) {
    return false;
  }
  if (message.type === "annotationStoreFailed") {
    return isLoad(message.save);
  }
  return (
    isLoad(message.revision) &&
    (message.save === undefined || isLoad(message.save)) &&
    (message.text === null || typeof message.text === "string")
  );
}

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

/** A number the host counts from zero. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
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
