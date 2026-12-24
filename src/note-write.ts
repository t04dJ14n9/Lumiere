/**
 * The writing half of Add Quote to Note (`note-inserter.ts`), built as a file
 * of its own that loads on the first use. It imports no module with state.
 */
import type * as vscode from "vscode";
import type { LastNote, VSCodianNotes, Workbench } from "./note-inserter";
import { planInsertion } from "./note-insertion";

/** Into `note`, in whichever editor still has it open; false when none does. */
export async function writeNote(
  {
    workbench,
    vscodian,
    note,
  }: { workbench: Workbench; vscodian: VSCodianNotes; note: LastNote },
  text: string,
): Promise<boolean> {
  const { uri, editorId } = note;
  const panels = (vscodian.api()?.getEditors() ?? []).filter(
    (editor) => editor.uri.toString() === uri,
  );
  const panel = chooseEditor(workbench, panels, {
    column: (editor) => editor.viewColumn,
    isLast: (editor) => editor.editorId === editorId,
  });
  const tab = textTab(workbench, note);
  if (tab && (editorId === undefined || !panel)) {
    return insertIntoText(workbench, tab, text);
  }
  return panel
    ? vscodian.insert(panel.editorId, (note, head) =>
        planInsertion(note, head, text),
      )
    : false;
}

/**
 * Of a note's open editors, the one used last; but one in the PDF's own group
 * would cover the PDF, so another is written when there is one.
 */
function chooseEditor<T>(
  workbench: Workbench,
  editors: readonly T[],
  of: {
    column: (editor: T) => vscode.ViewColumn | undefined;
    isLast: (editor: T) => boolean;
  },
): T | undefined {
  const pdf = workbench.window.tabGroups.activeTabGroup.viewColumn;
  const beside = editors.filter((editor) => of.column(editor) !== pdf);
  const choice = beside.length ? beside : editors;
  return choice.find(of.isLast) ?? choice[0];
}

/** A tab of a text editor on the note, and the URI it has it as. */
interface TextTab {
  tab: vscode.Tab;
  uri: vscode.Uri;
}

/** In the group the note was used in, else any; a diff has the note too. */
function textTab(workbench: Workbench, note: LastNote): TextTab | undefined {
  const tabs = workbench.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .flatMap((tab): TextTab[] => {
      const { input } = tab;
      let uri: vscode.Uri | undefined;
      if (input instanceof workbench.TabInputText) {
        uri = input.uri;
      } else if (input instanceof workbench.TabInputTextDiff) {
        uri = input.modified;
      }
      return uri?.toString() === note.uri ? [{ tab, uri }] : [];
    });
  const column = ({ tab }: TextTab) => tab.group.viewColumn;
  return chooseEditor(workbench, tabs, {
    column,
    isLast: (entry) => column(entry) === note.viewColumn,
  });
}

async function insertIntoText(
  workbench: Workbench,
  { tab, uri }: TextTab,
  text: string,
): Promise<boolean> {
  const document = await workbench.workspace.openTextDocument(uri);
  const editor = await workbench.window.showTextDocument(document, {
    viewColumn: tab.group.viewColumn,
    // A diff is left as it is: the note opens beside it in its group.
    preview: tab.isPreview && tab.input instanceof workbench.TabInputText,
  });
  const note = document.getText().replace(/\r\n/g, "\n");
  const { active } = editor.selection;
  const head =
    document.offsetAt(active) -
    (document.eol === workbench.EndOfLine.CRLF ? active.line : 0);
  const { from, to, insert, caret } = planInsertion(note, head, text);
  const position = (content: string, offset: number) => {
    const lines = content.slice(0, offset).split("\n");
    return new workbench.Position(lines.length - 1, lines.at(-1)!.length);
  };
  const range = new workbench.Range(position(note, from), position(note, to));
  // One edit is one undo step; VS Code writes the note's own line ends.
  if (!(await editor.edit((edit) => edit.replace(range, insert)))) {
    return false;
  }
  const cursor = position(note.slice(0, from) + insert, caret);
  editor.selection = new workbench.Selection(cursor, cursor);
  editor.revealRange(new workbench.Range(cursor, cursor));
  return true;
}
