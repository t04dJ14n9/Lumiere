/** Ask the extension for the text around a note's link, and pass it on. */
import type { NotePreviewHostMessage } from "../shared/backlink-messages";
import type { NoteWindow } from "../shared/note-window";
import type { PdfBacklinkHit } from "../shared/pdf-backlink-index";
import { postToHost } from "./host";

let lastRequest = 0;
const waiting = new Map<number, (window: NoteWindow) => void>();

/** `receive` gets the answer, if one comes before the returned call. */
export function requestNotePreview(
  { noteUri, linkOffset }: PdfBacklinkHit,
  receive: (window: NoteWindow) => void,
): () => void {
  const requestId = ++lastRequest;
  waiting.set(requestId, receive);
  postToHost({ type: "previewNote", requestId, noteUri, linkOffset });
  return () => void waiting.delete(requestId);
}

export function receiveNotePreview(message: NotePreviewHostMessage): void {
  waiting.get(message.requestId)?.(message);
}
