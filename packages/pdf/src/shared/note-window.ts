/**
 * The part of a note around one of its links, which the extension sends for
 * the card on a highlight; the viewer finds the link's block in it
 * (`note-preview.ts`). Apart from that module so the extension's bundle gets
 * this much and no Markdown renderer. Offsets are UTF-16 offsets in the text,
 * as the vault index gives them.
 */

/** How much of the note is sent on each side of the link. */
const WINDOW_SIDE = 4_000;

/** The longest `text` of a window. */
export const MAX_WINDOW_LENGTH = 2 * WINDOW_SIDE;

export interface NoteWindow {
  text: string;
  /** Where the link starts in `text`. */
  offset: number;
  /** Whether `text` starts where the note does, so may open with properties. */
  atStart: boolean;
}

export function noteWindow(note: string, linkOffset: number): NoteWindow {
  const offset = Math.min(linkOffset, note.length);
  let start = Math.max(0, offset - WINDOW_SIDE);
  const line = note.indexOf("\n", start);
  // A part line is dropped, unless it is the link's own.
  if (start > 0 && line >= 0 && line < offset) {
    start = line + 1;
  }
  return {
    text: note.slice(start, offset + WINDOW_SIDE),
    offset: offset - start,
    atStart: start === 0,
  };
}
