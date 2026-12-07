import type { Logger } from "@workshop/core";
import type { Dialogs, HostDocument, HostSettings } from "./host";

/** What a jump into a note needs from a window plugin's services. */
export interface NoteJumps {
  vaults: {
    open(uri: string, options: { offset: number }): Promise<void>;
  };
  settings: Pick<HostSettings, "forNote">;
  dialogs: Pick<Dialogs, "inform">;
  logger: Logger;
}

/** What the reader is told, and what is logged, when a jump cannot happen. */
export interface NoteJumpMessages {
  /** Shown when the Links plugin is off for the note. */
  linksOff: string;
  /** Logged with the error when opening the note fails. */
  failed: string;
}

/**
 * Opens a note at an offset in the file, in Lumiere. The jump is carried out
 * by the Links plugin of the note's editor: it registers the editor's reveal
 * with the navigation service and moves the view. A window plugin cannot
 * inject Links, which runs once per note; with Links off for the note
 * (`document` is its open editor's, if any) the jump would wait for a reveal
 * that never registers and do nothing, so the reader is told instead. Any
 * other failure is logged: jumps run from tree rows and pickers, which have
 * nowhere to show it.
 */
export async function openNoteAt(
  jumps: NoteJumps,
  note: { uri: string; document: HostDocument | undefined },
  sourceOffset: number,
  messages: NoteJumpMessages,
): Promise<void> {
  const { document } = note;
  if (
    document &&
    jumps.settings.forNote(document).features?.links?.enabled === false
  ) {
    jumps.dialogs.inform(messages.linksOff);
    return;
  }
  try {
    await jumps.vaults.open(note.uri, { offset: sourceOffset });
  } catch (error) {
    jumps.logger.warn(messages.failed, error);
  }
}
