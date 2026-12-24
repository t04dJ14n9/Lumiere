/**
 * Host ↔ viewer messages for vault Markdown → PDF backlink overlays.
 * Validation lives here so messages.ts stays under the file size limit.
 */
import {
  parsePdfBacklinkHits,
  type PdfBacklinkHit,
} from "./pdf-backlink-index";
import { MAX_WINDOW_LENGTH, type NoteWindow } from "./note-window";

export type OpenBacklinkNoteMessage = {
  type: "openBacklinkNote";
  noteUri: string;
  linkOffset: number;
};

/** The card on a highlight asks for the text around one of its links. */
export type PreviewNoteMessage = Omit<OpenBacklinkNoteMessage, "type"> & {
  type: "previewNote";
  requestId: number;
};

export type NotePreviewHostMessage = NoteWindow & {
  type: "notePreview";
  requestId: number;
};

export type PdfBacklinksHostMessage = {
  type: "pdfBacklinks";
  load: number;
  hits: PdfBacklinkHit[];
};

const MAX_NOTE_URI = 8_192;

/** An `openBacklinkNote` from the viewer, if every field holds. */
export function parseOpenBacklinkNote(
  message: Record<string, unknown>,
): OpenBacklinkNoteMessage | undefined {
  if (
    typeof message.noteUri !== "string" ||
    message.noteUri.length < 1 ||
    message.noteUri.length > MAX_NOTE_URI ||
    typeof message.linkOffset !== "number" ||
    !Number.isSafeInteger(message.linkOffset) ||
    message.linkOffset < 0
  ) {
    return undefined;
  }
  return {
    type: "openBacklinkNote",
    noteUri: message.noteUri,
    linkOffset: message.linkOffset,
  };
}

export function parsePreviewNote(
  message: Record<string, unknown>,
): PreviewNoteMessage | undefined {
  const link = parseOpenBacklinkNote(message);
  const { requestId } = message;
  return link && isRequestId(requestId)
    ? { ...link, type: "previewNote", requestId }
    : undefined;
}

export function parseNotePreview(
  message: Record<string, unknown>,
): NotePreviewHostMessage | undefined {
  const { requestId, text, offset, atStart } = message;
  return isRequestId(requestId) &&
    typeof text === "string" &&
    text.length <= MAX_WINDOW_LENGTH &&
    typeof offset === "number" &&
    Number.isSafeInteger(offset) &&
    offset >= 0 &&
    offset <= text.length &&
    typeof atStart === "boolean"
    ? { type: "notePreview", requestId, text, offset, atStart }
    : undefined;
}

function isRequestId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

/**
 * A `pdfBacklinks` from the host. Its hits are cut to those that are hits, as
 * the viewer always read them; a message with no list of hits, or no load
 * number (0 before the first load), is no message of the extension's.
 */
export function parsePdfBacklinksMessage(
  message: Record<string, unknown>,
): PdfBacklinksHostMessage | undefined {
  const { load } = message;
  const hits = parsePdfBacklinkHits(message.hits);
  return typeof load === "number" &&
    Number.isSafeInteger(load) &&
    load >= 0 &&
    hits
    ? { type: "pdfBacklinks", load, hits }
    : undefined;
}
