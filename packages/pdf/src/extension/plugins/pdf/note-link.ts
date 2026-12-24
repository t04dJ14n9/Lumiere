import * as vscode from "vscode";
import { pathInVault } from "../../workspace-files";
import { t } from "@workshop/l10n";
import {
  NOTE_LINK_COMMAND_IDS,
  NOTE_LINK_MENU_COLORS,
  noteColorCommandId,
} from "../../../shared/command-ids";
import { parseLinkColors } from "../../../shared/link-colors";
import { plusPlace } from "../../../shared/pdf-location";
import {
  NOTE_LINK_FORMATS,
  type NoteLinkFormat,
} from "../../../shared/note-link-format";
import type { NoteInserter } from "../services";
import type { PdfPanel } from "./panel";
import type { PdfPanels } from "./panels";

/**
 * VSCodian PDF: Copy Link for Notes, a sibling of Copy Link for Agents that
 * writes Markdown a note can follow, in the colour asked for, and Add Quote
 * to Note, which puts the same text into the note used last. The viewer
 * composes the text (`shared/note-link-text.ts`). Neither is an agent
 * feature, so they belong to the viewer and never open an agent chat.
 */
export function registerNoteLinks(
  panels: PdfPanels,
  inserter: () => NoteInserter | undefined,
): vscode.Disposable {
  const ids = NOTE_LINK_COMMAND_IDS;
  const onActive = (id: string, run: (panel: PdfPanel) => Promise<boolean>) =>
    vscode.commands.registerCommand(id, async () => {
      const panel = panels.active;
      return panel && run(panel);
    });
  return vscode.Disposable.from(
    onActive(ids.copyLinkForNotes, (panel) => copyLinkForNotes(panel)),
    ...NOTE_LINK_MENU_COLORS.map((color) =>
      onActive(noteColorCommandId(color), (panel) =>
        copyLinkForNotes(panel, color),
      ),
    ),
    onActive(ids.copyLinkOtherColor, copyInPickedColor),
    onActive(ids.addToNote, (panel) => addToNote(panel, inserter())),
  );
}

/** Every name of the reader's palette that a link can carry. */
async function copyInPickedColor(panel: PdfPanel): Promise<boolean> {
  const palette = parseLinkColors(
    vscode.workspace
      .getConfiguration("vscodian.pdf", panel.uri)
      .get("linkColors"),
  );
  const names = Object.keys(palette).filter(
    (color) => plusPlace({ color }).color !== undefined,
  );
  const color = await vscode.window.showQuickPick(names, {
    title: t("Copy Link for Notes in Color"),
    placeHolder: t("Pick a color"),
  });
  return color !== undefined && copyLinkForNotes(panel, color);
}

function noteLinkFormat(panel: PdfPanel): NoteLinkFormat {
  const set = vscode.workspace
    .getConfiguration("vscodian.pdf", panel.uri)
    .get("noteLinkFormat");
  return NOTE_LINK_FORMATS.find((format) => format === set) ?? "quote";
}

/**
 * What a note gets for the selection, else the reading page, as the viewer
 * composes it. Undefined, after saying why, when there is nothing to give.
 */
async function composedText(
  panel: PdfPanel,
  color?: string,
): Promise<string | undefined> {
  const path = await pathInVault(panel.uri);
  if (path === undefined) {
    // A note opens a link inside its own vault only: a PDF outside every
    // workspace folder has no link a note could follow.
    void vscode.window.showWarningMessage(
      t(
        "A note can only open a PDF in its workspace folder, so Copy Link for Notes needs the PDF to be in one.",
      ),
    );
    return undefined;
  }
  const page = panel.view?.readingPage ?? panel.view?.page;
  const text = await panel.noteText({
    path,
    format: noteLinkFormat(panel),
    ...(color === undefined ? {} : { color }),
    ...(page === undefined ? {} : { page }),
  });
  if (!text) {
    void vscode.window.showWarningMessage(t("Open a PDF page to copy a link."));
  }
  return text;
}

/** Clipboard only. Returns whether something was copied. */
export async function copyLinkForNotes(
  panel: PdfPanel,
  color?: string,
): Promise<boolean> {
  const text = await composedText(panel, color);
  if (!text) {
    return false;
  }
  await vscode.env.clipboard.writeText(text);
  return true;
}

/** Into the note used last; on the clipboard when there is none. */
export async function addToNote(
  panel: PdfPanel,
  inserter: NoteInserter | undefined,
): Promise<boolean> {
  const text = await composedText(panel);
  if (!text) {
    return false;
  }
  if (await inserter?.insert(text)) {
    return true;
  }
  await vscode.env.clipboard.writeText(text);
  void vscode.window.showInformationMessage(
    t("No note to add to, so the quote was copied. Click in a note first."),
  );
  return true;
}
