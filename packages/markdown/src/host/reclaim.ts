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
  usesTextFirstRoute,
  routesMarkdownThroughText,
} from "./workspace-editor-heal";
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
  const workspaceDefault = () =>
    usesTextFirstRoute(memory) && routesMarkdownThroughText();
  const scheduler = createReclaimScheduler({
    open: transfer.open,
    readSelection: nativeSelectionRange,
    waitForTextSelection: workspaceDefault,
  });
  const judge = createReclaimJudge({
    recentTransfers,

    swaps,
    workspaceDefault,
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
      shouldTransfer: selectionTransfers(workspaceDefault),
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
      swaps
        .adopt(vscode.window.tabGroups.all.flatMap((group) => group.tabs))
        .forEach(judge);
    },
    /**
     * Once per workspace: move notes that opened in the text editor before
     * VSCodian started (a Codespace's first file) into VSCodian, in place.
     */
    reopenOnFirstActivation: () =>
      reopenOnFirstActivation(memory, workspaceDefault(), scheduler.schedule),
  };
}

function reopenOnFirstActivation(
  memory: vscode.Memento | undefined,
  workspaceDefault: boolean,
  schedule: ReturnType<typeof createReclaimScheduler>["schedule"],
): void {
  if (!memory || memory.get(FIRST_ACTIVATION_KEY, false)) {
    return;
  }
  void memory.update(FIRST_ACTIVATION_KEY, true);
  for (const { tab, uri } of firstActivationNotes(workspaceDefault)) {
    schedule(tab, uri, "text");
  }
}

function firstActivationNotes(workspaceDefault: boolean) {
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
    isNote: (uri) => reclaimContext(uri, workspaceDefault).isNote(uri),
    isVSCodians: (uri) => reclaimContext(uri, workspaceDefault).associated(uri),
    isOptedOut: (uri) => reclaimContext(uri, workspaceDefault).bypassed(uri),
  });
}

/** Whether a command's selection change moves the note into VSCodian. */
function selectionTransfers(workspaceDefault: () => boolean) {
  return (tab: vscode.Tab, uri: string) =>
    shouldTransferSelection(
      () =>
        shouldReclaim(
          { uri, before: "none", after: kindOf(tab) },
          reclaimContext(uri, workspaceDefault(), kindOf(tab)),
        ),
      () => hasSelectionTarget(nativeSelectionRange(tab, uri)),
    );
}

function createReclaimJudge(options: {
  recentTransfers: Bypass;
  swaps: TabSwaps<vscode.Tab>;
  workspaceDefault: () => boolean;
  schedule: ReturnType<typeof createReclaimScheduler>["schedule"];
}) {
  return ({ tab, swap }: { tab: vscode.Tab; swap: TabSwap }) => {
    if (handoffLease.has(swap.uri)) {
      options.swaps.hold(tab, swap);
      return;
    }
    const context = reclaimContext(
      swap.uri,
      options.workspaceDefault(),
      swap.after,
    );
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
      textBypass.allow(swap.uri);
      if (swap.after === "text") {
        readerText.keep(swap.uri);
      }
      return;
    }
    options.schedule(
      tab,
      swap.uri,
      swap.after === "text" ? "text" : "immediate",
    );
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
