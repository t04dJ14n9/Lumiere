import * as vscode from "vscode";
import { TabClaim } from "./handoff-mirror";
import type {
  EditPromptVisibility,
  MirrorClaim,
} from "../plugins/cursorBridge/handoff";

const ARM_GRACE_MS = 500;
const POLL_MS = 250;
/** Ctrl+W / Close All often activate another tab before removing the mirror. */
const LEAVE_SETTLE_MS = 50;

export type EditEnd = {
  /**
   * When true, dismiss may put Live Preview back where the mirror was.
   * False when the reader already closed the mirror (Ctrl+W, Close All).
   */
  readonly restore: boolean;
};

/**
 * Hard backups for Edit-mirror cleanup: the handoff's text tab closed, or the
 * active tab/editor leaving it. The mirror is the tab `claim` holds (the one
 * dismiss closes), never any text tab of the note: one the reader has, in
 * another group, neither keeps the Edit alive nor counts as the mirror when it
 * is active. With no claimed tab (Cursor reused the reader's own), there is
 * no mirror to watch and the watcher ends once the opening grace has passed.
 * Cursor has no public Edit-end event; the primary UX is a status-bar dismiss
 * control in cursorBridge host. An optional when-probe visibility signal may
 * also fire if Cursor exposes prompt context keys that make the contributed
 * Explorer probe appear.
 */
export function watchCursorEditEnd(
  uri: string,
  onEnd: (end: EditEnd) => void,
  prompt: EditPromptVisibility,
  claim: MirrorClaim,
): { dispose(): void } {
  const target = vscode.Uri.parse(uri).toString();
  // A claim this surface did not make holds no tab of the note's.
  const mirror = claim instanceof TabClaim ? claim : new TabClaim(target);
  return watchMirror(target, mirror, onEnd, prompt);
}

function watchMirror(
  target: string,
  mirror: TabClaim,
  onEnd: (end: EditEnd) => void,
  prompt: EditPromptVisibility,
): { dispose(): void } {
  const armedAt = Date.now();
  let hasSeenPrompt = prompt.visible;
  let isDisposed = false;
  const leave = settleLeave(mirror, target, finish);
  const sample = () => {
    if (isDisposed || Date.now() - armedAt < ARM_GRACE_MS) {
      return;
    }
    if (!mirror.isOpen()) {
      finish({ restore: false });
    } else if (hasLeftMirror(mirror, target)) {
      leave.start();
    }
  };
  const observePrompt = (visible: boolean) => {
    if (visible) {
      hasSeenPrompt = true;
    } else if (hasSeenPrompt) {
      // A real open→hidden transition needs no opening grace or focus cycle.
      finish({ restore: true });
    }
  };
  const onTabs = (event: vscode.TabChangeEvent) => {
    if (event.closed.some((tab) => mirror.owns(tab))) {
      finish({ restore: false });
    } else {
      sample();
    }
  };
  function finish(end: EditEnd) {
    if (!isDisposed) {
      dispose();
      onEnd(end);
    }
  }
  const interval = setInterval(sample, POLL_MS);
  const subscriptions = [
    vscode.window.tabGroups.onDidChangeTabs(onTabs),
    vscode.window.onDidChangeActiveTextEditor(sample),
    { dispose: prompt.onVisibilityChanged(observePrompt) },
  ];
  function dispose() {
    if (isDisposed) {
      return;
    }
    isDisposed = true;
    leave.clear();
    clearInterval(interval);
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  }
  return { dispose };
}

/**
 * A reader's close often activates another tab first, then removes the
 * mirror; a tab switch leaves the mirror in place. Decide once that settles.
 */
function settleLeave(
  mirror: TabClaim,
  target: string,
  finish: (end: EditEnd) => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    start() {
      timer ??= setTimeout(() => {
        timer = undefined;
        if (!mirror.isOpen()) {
          finish({ restore: false });
        } else if (hasLeftMirror(mirror, target)) {
          finish({ restore: true });
        }
      }, LEAVE_SETTLE_MS);
    },
    clear() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

function hasLeftMirror(mirror: TabClaim, uri: string): boolean {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (tab && !mirror.owns(tab)) {
    return true;
  }
  const editor = vscode.window.activeTextEditor;
  return editor !== undefined && editor.document.uri.toString() !== uri;
}
