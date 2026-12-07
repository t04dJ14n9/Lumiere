import type { HostDocument } from "../../shared/host";
import { openNoteAt, type NoteJumps } from "../../shared/note-jump";
import { t } from "@workshop/l10n";

/** What a jump to a heading needs from the plugin's services. */
export type HeadingJumps = NoteJumps;

/** Opens a note at a heading's offset in the file (see `openNoteAt`). */
export async function jumpToHeading(
  jumps: HeadingJumps,
  note: { uri: string; document: HostDocument | undefined },
  sourceOffset: number,
): Promise<void> {
  await openNoteAt(jumps, note, sourceOffset, {
    linksOff: t(
      "Markdown Outline jumps to headings through the Links plugin, which is off for this note.",
    ),
    failed: "Markdown Outline could not jump to the heading",
  });
}
