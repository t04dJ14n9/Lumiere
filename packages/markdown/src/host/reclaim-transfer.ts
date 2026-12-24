import * as vscode from "vscode";
import { shouldWarmBeforeReclaim } from "./reclaim-policy";
import type { Bypass, TabKind } from "./reclaim-policy";
import { MARKDOWN_EDITOR } from "../shared/editor-provider";
import { warmMarkdownDocument } from "./document-warm";
import type { NativeNavigation } from "./navigation";
import type { NavigationIntent } from "../shared/host";
import { openRange, withNativeSelectionOpen } from "./native-selection-open";
import {
  nativeEditorOf,
  selectionOf,
  type NativeSelection,
} from "./reclaim-selection";
import {
  hasVSCodianTabInGroup,
  kindOf,
  reclaimKey,
  resolveLiveNativeTab,
  showsNatively,
} from "./reclaim-tabs";
import { hasNativeOptOut } from "./reclaim-opt-out";
import { isMarkdownAbsentOnDisk } from "./markdown-absent-on-disk";
import { readerText } from "./reader-text";

const { viewType } = MARKDOWN_EDITOR;

interface ReclaimRequest {
  uri: string;
  /** Where the note was native: how the tab is found again (see currentTab). */
  column: vscode.ViewColumn;
  kind: TabKind;
  intent: NavigationIntent | undefined;
  at: number | undefined;
  to: number | undefined;
  /** Pin this native viewport top line in Live Preview (skip centering). */
  topLine: number | undefined;
  /**
   * The text editor the note is taken from. The Claude extension shows the
   * note and only then selects the line its link names; when that comes after
   * the tab has become VSCodian's, no event tells, but this object has it.
   */
  editor: vscode.TextEditor | undefined;
  /** Once reveal delivery has started, later same-tab jumps must supersede. */
  delivering?: boolean;
  /**
   * Sticky: an Open as Text / Edit lease was observed while this transfer was
   * still pending. textBypass TTL (10s) can expire before reveal readiness
   * (up to 15s), so the decision must outlive `has()` alone.
   */
  keepNative?: boolean;
}

export function createReclaimTransfer(
  navigation: NativeNavigation | undefined,
  recentTransfers: Bypass,
) {
  // Key by uri+column: Tab identity drifts when VS Code rebuilds the model.
  const pending = new Map<string, ReclaimRequest>();
  const capture = (tab: vscode.Tab, uri: string) => {
    const request = pending.get(reclaimKey(uri, tab.group.viewColumn));
    if (request?.uri === uri && !request.intent?.token.cancelled) {
      refreshRequestSelection(tab, uri, request);
    }
  };
  return {
    capture,
    open(tab: vscode.Tab, uri: string) {
      const shown = resolveLiveNativeTab(tab, uri);
      if (!shown) {
        return;
      }
      // Missing file: leave built-in Text Editor (dirty buffer until Save)
      // and keep it as the reader's text editor until that tab closes.
      // Do not openWith VSCodian or untitled-bridge (product lock 2026-11-04).
      if (isMarkdownAbsentOnDisk(uri)) {
        if (kindOf(shown) === "text") {
          readerText.keep(uri);
        }
        return;
      }
      startPendingReclaim({
        pending,
        recentTransfers,
        navigation,
        capture,
        shown,
        uri,
      });
    },
    dispose() {
      for (const request of pending.values()) {
        request.intent?.token.cancel();
      }
    },
  };
}

function startPendingReclaim(options: {
  pending: Map<string, ReclaimRequest>;
  recentTransfers: Bypass;
  navigation: NativeNavigation | undefined;
  capture: (tab: vscode.Tab, uri: string) => void;
  shown: vscode.Tab;
  uri: string;
}): void {
  const { pending, recentTransfers, navigation, capture, shown, uri } = options;
  const key = reclaimKey(uri, shown.group.viewColumn);
  const request = pending.get(key);
  if (request?.uri === uri && !request.intent?.token.cancelled) {
    // Before delivery: refresh the selection only. After revealOpened has
    // started, a later hunk must cancel and supersede that delivery.
    if (!request.delivering) {
      capture(shown, uri);
      return;
    }
    request.intent?.token.cancel();
  }
  recentTransfers.allow(uri);
  const next: ReclaimRequest = {
    uri,
    column: shown.group.viewColumn,
    kind: kindOf(shown),
    intent: navigation?.begin(),
    at: undefined,
    to: undefined,
    topLine: undefined,
    editor: undefined,
  };
  refreshRequestSelection(shown, uri, next);
  pending.set(key, next);
  void reopen(uri, next, navigation)
    .catch((error) => {
      console.error("VSCodian editor transfer failed", error);
    })
    .finally(() => {
      if (pending.get(key) === next) {
        pending.delete(key);
      }
    });
}

export function nativeSelectionRange(
  tab: vscode.Tab,
  uri: string,
): NativeSelection | undefined {
  const editor = nativeEditorOf(tab, uri);
  return editor && selectionOf(editor);
}

export function hasSelectionTarget(s?: NativeSelection): boolean {
  return s !== undefined && (s.at > 0 || (s.to !== undefined && s.to > s.at));
}

function refreshRequestSelection(
  tab: vscode.Tab,
  uri: string,
  request: ReclaimRequest,
): void {
  request.editor = nativeEditorOf(tab, uri) ?? request.editor;
  if (request.editor) {
    const selection = selectionOf(request.editor);
    request.at = selection.at;
    request.to = selection.to;
    request.topLine = selection.topLine;
  }
}

/** Transfer when ready, keeping any dirty text tab and its native undo. */
async function reopen(
  uri: string,
  request: ReclaimRequest,
  navigation?: NativeNavigation,
): Promise<void> {
  const target = vscode.Uri.parse(uri);
  // showTextDocument has already materialized a text tab's document. Avoid
  // another warm call and its awaits; Cursor Markdown still needs the reissue.
  const isDocumentOpen = vscode.workspace.textDocuments.some(
    (document) => document.uri.toString() === uri,
  );
  if (shouldWarmBeforeReclaim(request.kind, isDocumentOpen)) {
    await warmMarkdownDocument(target);
  }
  const native = reopenableTab(request);
  if (!native) {
    return;
  }
  const { column } = request;
  refreshRequestSelection(native, uri, request);
  const reusesPanel = hasVSCodianTabInGroup(native, uri);
  const open = () =>
    vscode.commands.executeCommand("vscode.openWith", target, viewType, {
      viewColumn: column,
      preview: native.isPreview,
    });
  // What the new panel opened at: it reads the range when VS Code creates it.
  let opened: ReturnType<typeof openRange>;
  const range = () => {
    refreshRequestSelection(native, uri, request);
    return (opened = openRange(request));
  };
  await withNativeSelectionOpen(uri, column, range, open);
  refreshRequestSelection(native, uri, request);
  const isMoved = request.at !== opened?.at || request.to !== opened?.to;
  // A topLine pin is applied by placeOpeningSelection (y:"start"). Centering
  // via revealOpened would move that line off the top of a new panel. A reused
  // panel never reads openingSelection, so it needs the explicit reveal, and
  // so does a line that was selected after the new panel had read it.
  if (
    navigation &&
    request.intent &&
    request.at !== undefined &&
    (reusesPanel || isMoved || request.topLine === undefined)
  ) {
    request.delivering = true;
    refreshRequestSelection(native, uri, request);
    await revealOpenedWatchingOptOut(uri, request, () =>
      navigation.revealOpened(
        uri,
        column,
        openRange(request)!,
        request.intent!,
      ),
    );
  }
  // Opt-outs or a superseding jump may land during the reveal wait. Do not
  // close a native tab the user just chose (Open as Text / Edit lease) or a
  // transfer that navigation cancelled. keepNative is sticky across bypass TTL.
  if (transferBlocked(uri, request)) {
    return;
  }
  await closeNativeTab(request);
}

/**
 * openWith opens a second tab beside the native one; left open, a Cursor
 * Markdown tab would sit next to the note's VSCodian tab. A second link's text
 * tab can have taken the VSCodian tab's place: closing that would leave none.
 */
async function closeNativeTab(request: ReclaimRequest): Promise<void> {
  const left = currentTab(request);
  if (left && !left.isDirty && hasVSCodianTabInGroup(left, request.uri)) {
    await vscode.window.tabGroups.close(left, true);
  }
}

/**
 * Reveal readiness can wait longer than textBypass TTL. Watch for an opt-out
 * during the wait, sticky-mark keepNative, and cancel so delivery stops.
 */
async function revealOpenedWatchingOptOut(
  uri: string,
  request: ReclaimRequest,
  deliver: () => Promise<void>,
): Promise<void> {
  const noteOptOut = () => {
    if (hasNativeOptOut(uri, request.kind)) {
      request.keepNative = true;
      request.intent?.token.cancel();
      return true;
    }
    return false;
  };
  if (noteOptOut()) {
    return;
  }
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    timer = setInterval(() => {
      noteOptOut();
    }, 25);
    await deliver();
  } finally {
    if (timer !== undefined) {
      clearInterval(timer);
    }
    noteOptOut();
  }
}

/** Warming can outlive a handoff, a newer jump, or the reader leaving this tab. */
function reopenableTab(request: ReclaimRequest): vscode.Tab | undefined {
  if (
    hasNativeOptOut(request.uri, request.kind) ||
    request.intent?.token.cancelled
  ) {
    return undefined;
  }
  const native = currentTab(request);
  return native && vscode.window.tabGroups.activeTabGroup.activeTab === native
    ? native
    : undefined;
}

function transferBlocked(uri: string, request: ReclaimRequest): boolean {
  return (
    Boolean(request.keepNative) ||
    hasNativeOptOut(uri, request.kind) ||
    Boolean(request.intent?.token.cancelled)
  );
}

/**
 * The transfer's native tab as the tab model shows it now. VS Code rebuilds
 * that model with new Tab objects, and no tab event, after some editor
 * changes (Cursor does right after openWith), so the tab is found again by
 * what it shows: a group holds at most one tab per editor and note.
 */
function currentTab(request: ReclaimRequest): vscode.Tab | undefined {
  const group = vscode.window.tabGroups.all.find(
    (candidate) => candidate.viewColumn === request.column,
  );
  return group?.tabs.find(
    (candidate) =>
      kindOf(candidate) === request.kind &&
      showsNatively(candidate, request.uri),
  );
}
