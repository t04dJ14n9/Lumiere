import type * as vscode from "vscode";
import type { MarkdownWorkshopApi } from "@workshop/markdown/host";
import type { NoteInserter } from "@workshop/pdf/host";
import type { planInsertion } from "./note-insertion";

/** The part of VS Code the inserter uses; `vscode` itself, or a fake. */
export type Workbench = Pick<
  typeof vscode,
  "window" | "workspace" | "Position" | "Range" | "Selection" | "EndOfLine"
> & {
  TabInputText: typeof vscode.TabInputText;
  TabInputTextDiff: typeof vscode.TabInputTextDiff;
};

/** VSCodian's side of the insertion (`insertIntoNote`). */
export interface VSCodianNotes {
  api(): MarkdownWorkshopApi | undefined;
  insert(
    editorId: string,
    plan: (note: string, head: number) => ReturnType<typeof planInsertion>,
  ): Promise<boolean>;
}

/** The Markdown note used last: which, and in which of the two editors. */
export interface LastNote {
  uri: string;
  /** VSCodian's editor; missing for a text editor. */
  editorId?: string;
  /** A text editor's group: the note can be open in two. */
  viewColumn?: vscode.ViewColumn | undefined;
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
      last = {
        uri: document.uri.toString(),
        viewColumn: editor!.viewColumn,
      };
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

/**
 * Add Quote to Note: writes into the Markdown note the reader used last, in
 * VSCodian or a text editor. When it has been closed there is no note: no
 * other is written instead. The writing loads on first use (`note-write.ts`).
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
      const { writeNote } = await import("./note-write");
      return writeNote({ workbench, vscodian, note: last }, text);
    },
  };
}
