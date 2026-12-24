import * as vscode from "vscode";
import { SourceCoordinates } from "../shared/document/coordinates";
import { reclaimKey, showsNatively } from "./reclaim-tabs";

export interface NativeSelection {
  at: number;
  to?: number;
  /** 0-based first visible line in the native editor viewport. */
  topLine?: number;
}

/** First visible line of a native editor; undefined when the viewport is empty. */
export function nativeViewportTopLine(
  visibleRanges: readonly { start: { line: number } }[] | undefined,
): number | undefined {
  const line = visibleRanges?.[0]?.start.line;
  if (typeof line !== "number" || !Number.isSafeInteger(line) || line < 0) {
    return undefined;
  }
  return line;
}

/** The active text editor, if it is the one `tab` shows the note in. */
export function nativeEditorOf(
  tab: vscode.Tab,
  uri: string,
): vscode.TextEditor | undefined {
  const editor = vscode.window.activeTextEditor;
  return editor?.viewColumn === tab.group.viewColumn &&
    editor.document.uri.toString() === uri &&
    showsNatively(tab, uri)
    ? editor
    : undefined;
}

/** What a text editor selects and shows; also of one no longer on screen. */
export function selectionOf(editor: vscode.TextEditor): NativeSelection {
  const document = editor.document;
  const coordinates = new SourceCoordinates(document.getText());
  const at = coordinates.toEditor(document.offsetAt(editor.selection.start));
  const to = coordinates.toEditor(document.offsetAt(editor.selection.end));
  const topLine = nativeViewportTopLine(editor.visibleRanges);
  const selection: NativeSelection = to > at ? { at, to } : { at };
  return topLine === undefined ? selection : { ...selection, topLine };
}

/**
 * Whether a command's selection change in a text editor (Go to Symbol, a
 * Search result) should move the note into VSCodian. The policy decides first:
 * it fires in every text editor, and most are not notes, while reading the
 * selection copies and splits the whole document.
 */
export function shouldTransferSelection(
  reclaims: () => boolean,
  hasTarget: () => boolean,
): boolean {
  return reclaims() && hasTarget();
}

/** Longest wait for a command's caret; some hosts never report it. */
const COMMAND_CARET_TIMEOUT_MS = 250;

type SelectionWait = "immediate" | "command";

type Transfer = (tab: vscode.Tab, uri: string) => void;

type ScheduleOptions = {
  open: Transfer;
};

export function createReclaimScheduler(options: ScheduleOptions) {
  const waiting = new Map<string, ReturnType<typeof setTimeout>>();
  const finish = (tab: vscode.Tab, uri: string): void => {
    const key = reclaimKey(uri, tab.group.viewColumn);
    if (waiting.has(key)) {
      clearTimeout(waiting.get(key));
      waiting.delete(key);
      options.open(tab, uri);
    }
  };
  const ready = (tab: vscode.Tab, uri: string, command = false): boolean => {
    if (!command || !waiting.has(reclaimKey(uri, tab.group.viewColumn))) {
      return false;
    }
    finish(tab, uri);
    return true;
  };
  /** `silent` is run instead of `open` when a command's caret does not come. */
  const schedule = (
    tab: vscode.Tab,
    uri: string,
    mode: SelectionWait,
    silent?: Transfer,
  ): void => {
    const key = reclaimKey(uri, tab.group.viewColumn);
    clearTimeout(waiting.get(key));
    if (mode === "immediate") {
      waiting.delete(key);
      options.open(tab, uri);
      return;
    }
    // VS Code can rebuild a Tab object before the matching caret arrives.
    waiting.set(
      key,
      setTimeout(() => {
        if (!silent) {
          finish(tab, uri);
          return;
        }
        waiting.delete(key);
        silent(tab, uri);
      }, COMMAND_CARET_TIMEOUT_MS),
    );
  };
  return {
    schedule,
    ready,
    dispose: () => {
      waiting.forEach((timer) => clearTimeout(timer));
      waiting.clear();
    },
  };
}

export function registerSelectionReclaim(options: {
  capture: (tab: vscode.Tab, uri: string) => void;
  ready: (tab: vscode.Tab, uri: string, command?: boolean) => boolean;
  shouldTransfer: (tab: vscode.Tab, uri: string) => boolean;
  transfer: (tab: vscode.Tab, uri: string) => void;
}): vscode.Disposable {
  const selection = vscode.window.onDidChangeTextEditorSelection((event) => {
    if (event.textEditor !== vscode.window.activeTextEditor) {
      return;
    }
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    const uri = event.textEditor.document.uri.toString();
    const command = event.kind === vscode.TextEditorSelectionChangeKind.Command;
    if (tab) {
      options.capture(tab, uri);
      if (options.ready(tab, uri, command)) {
        return;
      }
    }
    if (command && tab && options.shouldTransfer(tab, uri)) {
      options.transfer(tab, uri);
    }
  });
  // Tab notifications can precede the native editor snapshot. Its initial
  // selection arrives with activation, without a separate selection event.
  const activation = vscode.window.onDidChangeActiveTextEditor((editor) => {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    if (editor && tab) {
      options.capture(tab, editor.document.uri.toString());
    }
  });
  return vscode.Disposable.from(selection, activation);
}
