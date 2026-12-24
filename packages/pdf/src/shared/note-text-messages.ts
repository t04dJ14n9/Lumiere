/**
 * Host ↔ viewer messages for a note's text (Copy Link for Notes, Add Quote to
 * Note): the extension asks, and the viewer, which has the selection and the
 * page's text, composes it (`webview/note-text.ts`).
 */
import { NOTE_LINK_FORMATS, type NoteLinkFormat } from "./note-link-format";
import { plusPlace } from "./pdf-location";

export type NoteTextRequest = {
  type: "noteText";
  requestId: number;
  /** The PDF's path in its workspace folder, with no leading `/`. */
  path: string;
  format: NoteLinkFormat;
  color?: string;
  /** The reading page, to link when nothing is selected. */
  page?: number;
};

export type NoteTextAnswer = {
  type: "noteText";
  requestId: number;
  /** Missing when there is nothing to link. */
  text?: string;
};

const MAX_PATH = 4_096;
/** A quote is at most 100,000 characters (`noteLinkText`); prefixes and links add to it. */
const MAX_TEXT = 500_000;

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;

export function parseNoteTextRequest(
  message: Record<string, unknown>,
): NoteTextRequest | undefined {
  const { requestId, path, format, color, page } = message;
  if (
    !isCount(requestId) ||
    typeof path !== "string" ||
    path.length > MAX_PATH ||
    !/^\P{Cc}+$/u.test(path) ||
    !NOTE_LINK_FORMATS.includes(format as NoteLinkFormat) ||
    (color !== undefined && plusPlace({ color }).color === undefined) ||
    (page !== undefined && !isCount(page))
  ) {
    return undefined;
  }
  return {
    type: "noteText",
    requestId,
    path,
    format: format as NoteLinkFormat,
    ...(color === undefined ? {} : { color: color as string }),
    ...(page === undefined ? {} : { page }),
  };
}

export function parseNoteTextAnswer(
  message: Record<string, unknown>,
): NoteTextAnswer | undefined {
  const { requestId, text } = message;
  if (
    !isCount(requestId) ||
    (text !== undefined && (typeof text !== "string" || text.length > MAX_TEXT))
  ) {
    return undefined;
  }
  return {
    type: "noteText",
    requestId,
    ...(text === undefined ? {} : { text }),
  };
}
