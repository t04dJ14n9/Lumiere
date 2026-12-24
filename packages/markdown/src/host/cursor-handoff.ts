import * as vscode from "vscode";
import { handoffLease } from "./reclaim";
import { warmMarkdownDocument } from "./document-warm";
import { watchCursorEditEnd } from "./cursor-edit-end";
import { MARKDOWN_EDITOR } from "../shared/editor-provider";
import { CURSOR_COMMANDS } from "../plugins/cursorBridge/cursor";
import { SourceCoordinates } from "../shared/document/coordinates";
import {
  openRange,
  withNativeSelectionOpen,
  type NativeOpenRange,
} from "./native-selection-open";
import { nativeViewportTopLine } from "./reclaim-selection";
import { TabClaim, type MirrorPlace } from "./handoff-mirror";
import type {
  HandoffSurface,
  MirrorClaim,
  NativeDocument,
  NativeEditor,
} from "../plugins/cursorBridge/handoff";

/** Language id Cursor Edit / outline expect for note mirrors. */
const MARKDOWN_LANGUAGE = "markdown";

/**
 * Prompt bars that dismiss could not close (reader already closed the mirror).
 * Cleared on the next Edit so `modal.generate` does not reuse a dead bar.
 */
const staleEditPrompts = new Map<string, string>();

/** VS Code surface for cursorBridge selection mirror + reclaim lease. */
export function createCursorHandoffSurface(): HandoffSurface {
  return {
    watchEditEnd: watchCursorEditEnd,
    acquireLease(uri) {
      return handoffLease.acquire(uri);
    },
    nativeUri(uri) {
      return vscode.Uri.parse(uri);
    },
    async warm(uri) {
      await warmMarkdownDocument(vscode.Uri.parse(uri));
    },
    async open(uri) {
      const document = await openMarkdownDocument(vscode.Uri.parse(uri));
      return wrapDocument(document);
    },
    claimMirror(uri, inherited) {
      return new TabClaim(vscode.Uri.parse(uri).toString(), inherited);
    },
    show: showMirror,
    dismiss: dismissMirror,
    clearStaleEditPrompt,
  };
}

/**
 * Show the note as text with the selection. showTextDocument opens a new tab
 * in the active group, reuses the note's text tab when that group already has
 * one, and, with `workbench.editor.revealIfOpen`, reveals one in another
 * group. Only the tab it opens is this handoff's mirror (`claim` sees it
 * appear), so a text tab the reader already had is never closed on dismiss.
 */
async function showMirror(
  document: NativeDocument,
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  },
  claim: MirrorClaim,
): Promise<NativeEditor> {
  const native = await openMarkdownDocument(vscode.Uri.parse(document.uri));
  const editor = await claim.track(
    () =>
      vscode.window.showTextDocument(native, {
        preview: false,
        preserveFocus: false,
        selection: new vscode.Range(
          new vscode.Position(range.start.line, range.start.character),
          new vscode.Position(range.end.line, range.end.character),
        ),
      }),
    (shown) => shown.viewColumn,
  );
  return wrapEditor(editor);
}

async function dismissMirror(
  uri: string,
  options?: { restore?: boolean; promptId?: string; claim?: MirrorClaim },
): Promise<void> {
  const target = vscode.Uri.parse(uri);
  const targetKey = target.toString();
  const restore = options?.restore ?? true;
  // Only the tabs this handoff opened are ever closed. Without a claim, or
  // once its tab is gone, there is nothing to close.
  const claim = options?.claim instanceof TabClaim ? options.claim : undefined;
  claim?.release();
  // Reader focus before any prompt-close focus steal (C2 preserveFocus).
  const readerFocus = claim?.place();

  if (options?.promptId) {
    await closeEditPrompt(options.promptId, target, {
      restore,
      mirrorColumn: readerFocus?.viewColumn,
    });
  }

  const { closed, restoreRange } = await closeMirror(claim, targetKey, restore);
  // Closing the note's only view puts Live Preview back in its place, behind
  // any tab the reader moved on to. A mirror the reader closed stays closed.
  if (restore && closed && !hasVSCodianTab(targetKey)) {
    await reopenLivePreview(target, { closed, readerFocus, restoreRange });
  }
}

/** Capture selection + top visible line for Live Preview, then close the mirror. */
async function closeMirror(
  claim: TabClaim | undefined,
  targetKey: string,
  restore: boolean,
): Promise<{
  closed: MirrorPlace | undefined;
  restoreRange: NativeOpenRange | undefined;
}> {
  const column = claim?.place()?.viewColumn;
  const restoreRange =
    restore && column !== undefined
      ? captureMirrorOpenRange(targetKey, column)
      : undefined;
  return { closed: await claim?.close(), restoreRange };
}

/** Put Live Preview back where the closed mirror was, keeping the reader's focus. */
async function reopenLivePreview(
  target: vscode.Uri,
  mirror: {
    closed: MirrorPlace;
    readerFocus: MirrorPlace | undefined;
    restoreRange: NativeOpenRange | undefined;
  },
): Promise<void> {
  const { closed, readerFocus, restoreRange } = mirror;
  const mirrorColumn = closed.viewColumn;
  const open = () =>
    vscode.commands.executeCommand(
      "vscode.openWith",
      target,
      MARKDOWN_EDITOR.viewType,
      {
        viewColumn: mirrorColumn,
        preview: false,
        // The reader can leave while the prompt or the text tab is closing.
        preserveFocus:
          !(readerFocus?.focused ?? closed.focused) ||
          vscode.window.tabGroups.activeTabGroup.viewColumn !== mirrorColumn,
        background: !(readerFocus?.shown ?? closed.shown),
      },
    );
  if (restoreRange) {
    await withNativeSelectionOpen(
      target.toString(),
      mirrorColumn,
      () => restoreRange,
      open,
    );
  } else {
    await open();
  }
}

/**
 * Close Cursor's prompt bar before the mirror goes. Dismiss never opens a
 * new tab to do it: when the mirror is gone (Ctrl+W / Close All, or the reader
 * moved it), the bar closes in the note's text editor only if that is
 * already the active one; otherwise it is cleared on the next Ctrl+K.
 */
async function closeEditPrompt(
  promptId: string,
  target: vscode.Uri,
  mirror: { restore: boolean; mirrorColumn: vscode.ViewColumn | undefined },
): Promise<void> {
  const targetKey = target.toString();
  const activeGroup = vscode.window.tabGroups.activeTabGroup;
  const active = vscode.window.activeTextEditor;
  const input = activeGroup.activeTab?.input;
  let closed = false;
  if (mirror.mirrorColumn === activeGroup.viewColumn) {
    closed = await closeCursorPromptBar(promptId, target, mirror.mirrorColumn);
  } else if (
    (mirror.restore || mirror.mirrorColumn !== undefined) &&
    input instanceof vscode.TabInputText &&
    input.uri.toString() === targetKey &&
    active?.document.uri.toString() === targetKey &&
    active.viewColumn === activeGroup.viewColumn
  ) {
    closed = await closeCursorPromptBar(promptId, target);
  }
  if (closed) {
    staleEditPrompts.delete(targetKey);
  } else {
    // Returning to the mirror's column would take focus away from the reader.
    staleEditPrompts.set(targetKey, promptId);
  }
}

/**
 * Mirror text editor: the note's editor in the mirror's own column, else the
 * active one, else any still-visible one. The same note can also be open
 * natively in another column; its selection and scroll are not the mirror's,
 * so the column wins over focus. The focus-based guess is the fallback when
 * the host reports no editor of the note in that column.
 */
function mirrorTextEditor(
  targetKey: string,
  column: vscode.ViewColumn,
): vscode.TextEditor | undefined {
  const active = vscode.window.activeTextEditor;
  const isNote = (candidate: vscode.TextEditor) =>
    candidate.document.uri.toString() === targetKey;
  const inColumn = [
    ...(active ? [active] : []),
    ...vscode.window.visibleTextEditors,
  ].find((candidate) => isNote(candidate) && candidate.viewColumn === column);
  if (inColumn) {
    return inColumn;
  }
  if (active && isNote(active)) {
    return active;
  }
  return vscode.window.visibleTextEditors.find(isNote);
}

/** Selection + top-line pin for Live Preview after Chat/Edit dismiss. */
function captureMirrorOpenRange(
  targetKey: string,
  column: vscode.ViewColumn,
): NativeOpenRange | undefined {
  // Chat may steal focus before dismiss; do not require activeTextEditor.
  const editor = mirrorTextEditor(targetKey, column);
  if (!editor) {
    return undefined;
  }
  const document = editor.document;
  if (typeof document.offsetAt !== "function") {
    return undefined;
  }
  const coordinates = new SourceCoordinates(document.getText());
  const at = coordinates.toEditor(document.offsetAt(editor.selection.start));
  const end = coordinates.toEditor(document.offsetAt(editor.selection.end));
  return openRange({
    at,
    to: end > at ? end : undefined,
    topLine: nativeViewportTopLine(editor.visibleRanges),
    isCarried: true,
  });
}

function clearStaleEditPrompt(uri: string): void | Promise<void> {
  const promptId = staleEditPrompts.get(uri);
  if (!promptId) {
    return;
  }
  staleEditPrompts.delete(uri);
  return closeCursorPromptBar(promptId, vscode.Uri.parse(uri)).then(
    () => undefined,
  );
}

/**
 * Cursor's Close Prompt Bar needs an active code editor for the note. Focus
 * the mirror when another tab (or a custom editor) is active. A text tab that
 * has to be opened only to run the command is closed again afterwards: no
 * handoff claims it, so it would stay open as a stray.
 */
async function closeCursorPromptBar(
  promptId: string,
  uri: vscode.Uri,
  column?: vscode.ViewColumn,
): Promise<boolean> {
  const targetKey = uri.toString();
  const active = vscode.window.activeTextEditor;
  const activeIsMirror =
    active?.document.uri.toString() === targetKey &&
    (column === undefined || active.viewColumn === column);
  const opened = new TabClaim(targetKey);
  try {
    if (!activeIsMirror && !(await focusNote(uri, column, opened))) {
      return false;
    }
    await vscode.commands.executeCommand(
      CURSOR_COMMANDS.closePromptBar,
      promptId,
    );
    return true;
  } catch {
    return false;
  } finally {
    await opened.close();
  }
}

/** Show the note as text so a command can run in it; false when it cannot. */
async function focusNote(
  uri: vscode.Uri,
  column: vscode.ViewColumn | undefined,
  opened: TabClaim,
): Promise<boolean> {
  try {
    const document = await openMarkdownDocument(uri);
    if (
      column !== undefined &&
      column !== vscode.window.tabGroups.activeTabGroup.viewColumn
    ) {
      return false; // The reader left while the text document was opening.
    }
    await opened.track(
      () =>
        vscode.window.showTextDocument(document, {
          preview: false,
          preserveFocus: false,
          ...(column !== undefined ? { viewColumn: column } : {}),
        }),
      (shown) => shown.viewColumn,
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Open the note as a TextDocument with language `markdown`.
 *
 * User `files.associations` may map `*.md` to a custom-editor viewType string
 * (not a language id). That makes mirrors report Plain Text and can leave
 * Cursor’s Edit handler without a usable model. Force the real language id.
 */
async function openMarkdownDocument(
  uri: vscode.Uri,
): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(uri);
  if (document.languageId === MARKDOWN_LANGUAGE) {
    return document;
  }
  try {
    return await vscode.languages.setTextDocumentLanguage(
      document,
      MARKDOWN_LANGUAGE,
    );
  } catch {
    return document;
  }
}

function hasVSCodianTab(uri: string): boolean {
  return vscode.window.tabGroups.all.some((group) =>
    group.tabs.some(
      (tab) =>
        tab.input instanceof vscode.TabInputCustom &&
        tab.input.uri.toString() === uri &&
        tab.input.viewType === MARKDOWN_EDITOR.viewType,
    ),
  );
}

function wrapEditor(editor: vscode.TextEditor): NativeEditor {
  return {
    get document() {
      return wrapDocument(editor.document);
    },
    get selection() {
      return editor.selection;
    },
    isActive: () => vscode.window.activeTextEditor === editor,
  };
}

function wrapDocument(document: vscode.TextDocument): NativeDocument {
  return {
    uri: document.uri.toString(),
    get version() {
      return document.version;
    },
    getText: () => document.getText(),
    positionAt: (offset) => {
      const position = document.positionAt(offset);
      return { line: position.line, character: position.character };
    },
  };
}
