import * as vscode from "vscode";
import { SourceCoordinates } from "../shared/document/coordinates";
import { reclaimKey } from "./reclaim-tabs";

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

export function nativeSelectionRange(
  tab: vscode.Tab,
  uri: string,
  tabUri: (tab: vscode.Tab) => string | undefined,
): NativeSelection | undefined {
  const editor = vscode.window.activeTextEditor;
  if (
    !editor ||
    editor.viewColumn !== tab.group.viewColumn ||
    editor.document.uri.toString() !== uri ||
    tabUri(tab) !== uri
  ) {
    return undefined;
  }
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

/** A Search match has both ends. A caret, including one at offset 0, does not. */
function hasRangeSelection(selection: NativeSelection | undefined): boolean {
  return selection?.to !== undefined && selection.to > selection.at;
}

/** Longest wait for the text editor to report; it never does in some hosts. */
const EDITOR_REPORT_TIMEOUT_MS = 250;
/**
 * Wait after the text editor reports without a range. Search puts its range
 * in the editor's first snapshot or in a selection event right after it. An
 * open from Quick Open, the Explorer or a link never has one, and would
 * otherwise sit out the full timeout with its VSCodian tab not yet requested.
 */
const RANGE_SETTLE_MS = 40;

interface PendingWait {
  fallback: ReturnType<typeof setTimeout>;
  settling: boolean;
  waitForCommand: boolean;
}

type SelectionWait = "immediate" | "text" | "command";

function pendingWait(open: () => void, waitForCommand: boolean): PendingWait {
  return {
    fallback: setTimeout(open, EDITOR_REPORT_TIMEOUT_MS),
    settling: false,
    waitForCommand,
  };
}

type ScheduleOptions = {
  open: (tab: vscode.Tab, uri: string) => void;
  readSelection: (tab: vscode.Tab, uri: string) => NativeSelection | undefined;
  waitForTextSelection: () => boolean;
};

function clearPendingWaits(waiting: Map<string, PendingWait>): void {
  for (const pending of waiting.values()) {
    clearTimeout(pending.fallback);
  }
  waiting.clear();
}

export function createReclaimScheduler(options: ScheduleOptions) {
  const waiting = new Map<string, PendingWait>();
  const finish = (tab: vscode.Tab, uri: string): void => {
    const key = reclaimKey(uri, tab.group.viewColumn);
    const pending = waiting.get(key);
    if (pending) {
      clearTimeout(pending.fallback);
      waiting.delete(key);
      options.open(tab, uri);
    }
  };
  const ready = (tab: vscode.Tab, uri: string, command = false): boolean => {
    const pending = waiting.get(reclaimKey(uri, tab.group.viewColumn));
    if (!pending) {
      return false;
    }
    const selection = options.readSelection(tab, uri);
    if (pending.waitForCommand ? command : hasRangeSelection(selection)) {
      finish(tab, uri);
      return true;
    }
    if (!pending.waitForCommand && selection && !pending.settling) {
      pending.settling = true;
      clearTimeout(pending.fallback);
      pending.fallback = setTimeout(() => finish(tab, uri), RANGE_SETTLE_MS);
    }
    return false;
  };
  const schedule = (
    tab: vscode.Tab,
    uri: string,
    mode: SelectionWait,
  ): void => {
    const key = reclaimKey(uri, tab.group.viewColumn);
    clearTimeout(waiting.get(key)?.fallback);
    if (
      mode === "immediate" ||
      (mode === "text" && !options.waitForTextSelection())
    ) {
      waiting.delete(key);
      options.open(tab, uri);
      return;
    }
    // VS Code can rebuild a Tab object before the matching caret arrives.
    const pending = pendingWait(() => finish(tab, uri), mode === "command");
    waiting.set(key, pending);
    if (mode === "text" && !ready(tab, uri)) {
      // Search may set the initial selection after the tab event, without
      // emitting another notification. Sample it on the next turn as well.
      setTimeout(() => {
        if (waiting.get(key) === pending) {
          ready(tab, uri);
        }
      }, 0);
    }
  };
  return {
    schedule,
    ready,
    dispose: () => clearPendingWaits(waiting),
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
      const uri = editor.document.uri.toString();
      options.ready(tab, uri);
      options.capture(tab, uri);
    }
  });
  return vscode.Disposable.from(selection, activation);
}
