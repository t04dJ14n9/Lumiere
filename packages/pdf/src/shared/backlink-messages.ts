/**
 * Host ↔ viewer messages for vault Markdown → PDF backlink overlays.
 * Validation lives here so messages.ts stays under the file size limit.
 */
import {
  parsePdfBacklinkHits,
  type PdfBacklinkHit,
} from "./pdf-backlink-index";

export type OpenBacklinkNoteMessage = {
  type: "openBacklinkNote";
  noteUri: string;
  linkOffset: number;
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
