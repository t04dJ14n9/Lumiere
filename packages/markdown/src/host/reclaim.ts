import * as vscode from "vscode";
import {
  Bypass,
  isReclaimableNote,
  shouldHoldNativeAfterReclaim,
  shouldReclaim,
  TabSwaps,
} from "./reclaim-policy";
import type { TabSwap } from "./reclaim-policy";
import { reclaimContext } from "./reclaim-context";
import { textBypass, handoffLease, hasNativeOptOut } from "./reclaim-opt-out";
import {
  createReclaimTransfer,
  hasSelectionTarget,
  nativeSelectionRange,
} from "./reclaim-transfer";
import { isMarkdownAbsentOnDisk } from "./markdown-absent-on-disk";
import { readerText } from "./reader-text";
import type { NativeNavigation } from "./navigation";
import {
  createReclaimScheduler,
  registerSelectionReclaim,
  shouldTransferSelection,
} from "./reclaim-selection";
import {
  hasVSCodianTabInGroup,
  kindOf,
  labelUri,
  tabModel,
  uriOf,
} from "./reclaim-tabs";
import {
  FIRST_ACTIVATION_KEY,
  notesToReopen,
  type OpenTab,
} from "./first-activation-policy";

export { textBypass, handoffLease } from "./reclaim-opt-out";

/** Returns the note whose Cursor Edit session this tab change ended. */
function releaseLeaseWithoutTextTab(tab: vscode.Tab): string | undefined {
  const uri = uriOf(tab) ?? labelUri(tab);
  if (!uri || !handoffLease.has(uri)) {
    return undefined;
  }
  // Same-URI custom tabs can close or become inactive during Cursor Edit.
  // Established sessions end only when no native text tab remains in any group.
  // Pending handoffs keep their own tokens while warming/opening the next tab.
  const hasNativeTextTab = vscode.window.tabGroups.all.some((group) =>
    group.tabs.some(
      (candidate) =>
        candidate.input instanceof vscode.TabInputText &&
        candidate.input.uri.toString() === uri,
    ),
  );
  if (!hasNativeTextTab) {
    handoffLease.clear(uri);
  }
  return handoffLease.has(uri) ? undefined : uri;
}

/**
 * Reclaim native text / Cursor Markdown tabs into VSCodian when enabled.
 * Opt-in `reclaimInPlaceTextEditor` also reclaims in-place workbench→text /
 * other→text (Claude); off by default. Open as Text / Toggle / handoff stay.
 */
export function registerReclaim(
  navigation?: NativeNavigation,
  memory?: vscode.Memento,
): vscode.Disposable & {
  adoptOpenTabs(): void;
  reopenOnFirstActivation(): void;
} {
  const recentTransfers = new Bypass();
  const transfer = createReclaimTransfer(navigation, recentTransfers);
  const swaps = new TabSwaps(tabModel);
  readerText.restore(memory);
  const scheduler = createReclaimScheduler({ open: transfer.open });
  const judge = createReclaimJudge({
    recentTransfers,

    swaps,
    schedule: scheduler.schedule,
  });
  const tabs = vscode.window.tabGroups.onDidChangeTabs((event) => {
    const ended = [...event.closed, ...event.opened, ...event.changed]
      .map(releaseLeaseWithoutTextTab)
      .filter((uri): uri is string => uri !== undefined);
    readerText.forgetClosed(event.closed);
    swaps.next(event, new Set(ended)).forEach(judge);
  });
  const stop = vscode.Disposable.from(
    tabs,
    registerSelectionReclaim({
      capture: transfer.capture,
      ready: scheduler.ready,
      shouldTransfer: selectionTransfers,
      transfer: transfer.open,
    }),
    scheduler,
    transfer,
  );
  return {
    dispose: () => stop.dispose(),
    /**
     * Judge the tabs already open, once, when the extension starts: notes the
     * window restored, or that were opened before it started, as text.
     */
    adoptOpenTabs() {
      // Kept notes whose text tab the last window closed are not kept now.
      readerText.forgetClosed();
      // A note the first activation moves is not judged here: judging keeps it
      // as text where reclaim is off, before it can move.
      const moving = new Set(
        pendingFirstActivation(memory).map((note) => note.tab),
      );
      swaps
        .adopt(vscode.window.tabGroups.all.flatMap((group) => group.tabs))
        .filter(({ tab }) => !moving.has(tab))
        .forEach(judge);
    },
    /**
     * Once per workspace: move the note in front that opened in the text editor
     * before VSCodian started (a Codespace's first file) into VSCodian.
     */
    reopenOnFirstActivation: () =>
      reopenOnFirstActivation(memory, scheduler.schedule),
  };
}

function reopenOnFirstActivation(
  memory: vscode.Memento | undefined,
  schedule: ReturnType<typeof createReclaimScheduler>["schedule"],
): void {
  const notes = pendingFirstActivation(memory);
  void memory?.update(FIRST_ACTIVATION_KEY, true);
  for (const { tab, uri } of notes) {
    schedule(tab, uri, "immediate");
  }
}

/** The notes this activation moves, if it is the workspace's first. */
function pendingFirstActivation(memory: vscode.Memento | undefined) {
  return memory && !memory.get(FIRST_ACTIVATION_KEY, false)
    ? firstActivationNotes()
    : [];
}

function firstActivationNotes() {
  const active = vscode.window.tabGroups.activeTabGroup.activeTab;
  const tabs = vscode.window.tabGroups.all.flatMap((group) =>
    group.tabs.flatMap((tab): OpenTab<vscode.Tab>[] => {
      const uri = uriOf(tab);
      return uri
        ? [
            {
              tab,
              uri,
              kind: kindOf(tab),
              isDirty: tab.isDirty,
              isActive: tab === active,
            },
          ]
        : [];
    }),
  );
  return notesToReopen(tabs, {
    isNote: (uri) => reclaimContext(uri).isNote(uri),
    isVSCodians: (uri) => reclaimContext(uri).associated(uri),
    isOptedOut: (uri) => {
      const context = reclaimContext(uri);
      return context.turnedOff || context.bypassed(uri);
    },
  });
}

/** Whether a command's selection change moves the note into VSCodian. */
function selectionTransfers(tab: vscode.Tab, uri: string): boolean {
  return shouldTransferSelection(
    () =>
      shouldReclaim(
        { uri, before: "none", after: kindOf(tab) },
        reclaimContext(uri, kindOf(tab)),
      ),
    () => hasSelectionTarget(nativeSelectionRange(tab, uri)),
  );
}

function createReclaimJudge(options: {
  recentTransfers: Bypass;
  swaps: TabSwaps<vscode.Tab>;
  schedule: ReturnType<typeof createReclaimScheduler>["schedule"];
}) {
  return ({ tab, swap }: { tab: vscode.Tab; swap: TabSwap }) => {
    if (handoffLease.has(swap.uri)) {
      options.swaps.hold(tab, swap);
      return;
    }
    const context = reclaimContext(swap.uri, swap.after);
    if (!shouldReclaim(swap, context)) {
      keepSkippedText(swap, context);
      return;
    }
    // showTextDocument opens a sibling tab before reporting the requested line.
    // Let its command deliver the caret, including a jump to the first line.
    if (context.reclaimInPlace && isNewTextSibling(tab, swap)) {
      options.schedule(tab, swap.uri, "command");
      return;
    }
    const hasTarget = hasSelectionTarget(nativeSelectionRange(tab, swap.uri));
    if (
      shouldHoldNativeAfterReclaim({
        recentTransfer: options.recentTransfers.has(swap.uri),
        reclaimable: true,
        hasSelectionTarget: hasTarget,
      })
    ) {
      // Unless a chat link opened it: its line comes just after the tab.
      // The same line again is restored with the editor, so no event tells.
      options.schedule(tab, swap.uri, "command", () => {
        if (hasSelectionTarget(nativeSelectionRange(tab, swap.uri))) {
          options.schedule(tab, swap.uri, "immediate");
          return;
        }
        textBypass.allow(swap.uri);
        if (swap.after === "text") {
          readerText.keep(swap.uri);
        }
      });
      return;
    }
    options.schedule(tab, swap.uri, "immediate");
  };
}

function isNewTextSibling(tab: vscode.Tab, swap: TabSwap): boolean {
  return (
    swap.after === "text" &&
    swap.before === "none" &&
    hasVSCodianTabInGroup(tab, swap.uri)
  );
}

function keepSkippedText(
  swap: TabSwap,
  context: ReturnType<typeof reclaimContext>,
): void {
  // Off: keep text skips. On: no keep for unbidden workbench→text, and no
  // keep for none→text that failed only as unassociated (missing
  // workspaceEditor with associations already `"default"`).
  const unbiddenInPlace = context.reclaimInPlace && swap.before === "workbench";
  const unassociatedNewText =
    context.enabled && swap.before === "none" && !context.associated(swap.uri);
  const keep =
    swap.after === "text" &&
    isReclaimableNote(swap.uri) &&
    (hasNativeOptOut(swap.uri) ||
      isMarkdownAbsentOnDisk(swap.uri) ||
      (!unbiddenInPlace && !unassociatedNewText));
  if (keep) {
    readerText.keep(swap.uri);
  }
}
