import type * as vscode from "vscode";
import type { MarkdownWorkshopApi } from "@workshop/markdown/host";
import type { NoteInserter } from "@workshop/pdf/host";
import { planInsertion } from "./note-insertion";

/** The part of VS Code the inserter uses; `vscode` itself, or a fake. */
export type Workbench = Pick<
  typeof vscode,
  "window" | "workspace" | "Position" | "Range" | "Selection" | "EndOfLine"
> & { TabInputText: typeof vscode.TabInputText };

/** VSCodian's side of the insertion (`insertIntoNote`). */
export interface VSCodianNotes {
  api(): MarkdownWorkshopApi | undefined;
  insert(
    editorId: string,
    plan: (note: string, head: number) => ReturnType<typeof planInsertion>,
  ): Promise<boolean>;
}

/** The Markdown note used last: which, and in which of the two editors. */
interface LastNote {
  uri: string;
  /** VSCodian's editor; missing for a text editor. */
  editorId?: string;
}

/** Which Markdown note the reader used last, as they move between editors. */
function trackLastNote(workbench: Workbench) {
  let last: LastNote | undefined;
  const isWritten = (uri: vscode.Uri): boolean =>
    uri.scheme === "file" ||
    uri.scheme === "untitled" ||
    workbench.workspace.fs.isWritableFileSystem(uri.scheme) === true;
  const useText = (editor: vscode.TextEditor | undefined): void => {
    const document = editor?.document;
    if (document?.languageId === "markdown" && isWritten(document.uri)) {
      last = { uri: document.uri.toString() };
    }
  };
  return {
    last: () => last,
    watch(): vscode.Disposable {
      useText(workbench.window.activeTextEditor);
      return workbench.window.onDidChangeActiveTextEditor(useText);
    },
    follow(api: MarkdownWorkshopApi): vscode.Disposable[] {
      const use = (editor = api.getActiveEditor()): void => {
        if (editor && isWritten(editor.uri)) {
          last = { uri: editor.uri.toString(), editorId: editor.editorId };
        }
      };
      use();
      return [
        api.onDidChangeActiveEditor((editor) => editor && use(editor)),
        // A tab that moved on to another note keeps its editor.
        api.onDidChangeSelection(({ editorId }) => {
          const active = api.getActiveEditor();
          if (active?.editorId === editorId) {
            use(active);
          }
        }),
      ];
    },
  };
}

/** The text editor tab on the note, if one is open. */
function textTab(workbench: Workbench, uri: string): vscode.Tab | undefined {
  return workbench.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .find(
      ({ input }) =>
        input instanceof workbench.TabInputText && input.uri.toString() === uri,
    );
}

/**
 * Add Quote to Note: writes into the Markdown note the reader used last, in
 * VSCodian or a text editor. When it has been closed there is no note: no
 * other is written instead.
 */
export function createNoteInserter(
  workbench: Workbench,
  vscodian: VSCodianNotes,
): NoteInserter & Omit<ReturnType<typeof trackLastNote>, "last"> {
  const tracker = trackLastNote(workbench);
  return {
    watch: tracker.watch,
    follow: tracker.follow,
    async insert(text) {
      const last = tracker.last();
      if (!last) {
        return false;
      }
      const { uri, editorId } = last;
      const panels = (vscodian.api()?.getEditors() ?? []).filter(
        (editor) => editor.uri.toString() === uri,
      );
      const panel =
        panels.find((editor) => editor.editorId === editorId) ?? panels[0];
      const tab = textTab(workbench, uri);
      if (tab && (editorId === undefined || !panel)) {
        return insertIntoText(workbench, tab, text);
      }
      return panel
        ? vscodian.insert(panel.editorId, (note, head) =>
            planInsertion(note, head, text),
          )
        : false;
    },
  };
}

async function insertIntoText(
  workbench: Workbench,
  tab: vscode.Tab,
  text: string,
): Promise<boolean> {
  const { uri } = tab.input as vscode.TabInputText;
  const document = await workbench.workspace.openTextDocument(uri);
  const editor = await workbench.window.showTextDocument(document, {
    viewColumn: tab.group.viewColumn,
    preview: tab.isPreview,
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
