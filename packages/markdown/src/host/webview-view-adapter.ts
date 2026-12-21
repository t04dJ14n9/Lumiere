import * as vscode from "vscode";
import type { WebviewViewHandlers, WorkbenchViews } from "../shared/host";
import {
  attachWebviewView,
  type BareWebviewView,
} from "../shared/host/webview-page";
import { viewReadyContext } from "../shared/view-context";
import { listen, vscodianWebview } from "./panel-adapter";

/** One contributed webview view: who provides it and what VS Code shows. */
interface ViewSlot {
  readonly dist: vscode.Uri;
  handlers: WebviewViewHandlers | undefined;
  live: vscode.WebviewView | undefined;
  detach: (() => void) | undefined;
}

/**
 * Webview views, each registered with VS Code once and kept for the
 * extension's lifetime. VS Code never resolves a view that is already
 * showing for a provider registered after the first was disposed, so a
 * plugin that stops and starts again would get nothing. Instead the stopped
 * plugin only detaches, and the next one is handed the live view.
 */
export function createWebviewViews(
  extensionUri: vscode.Uri,
): WorkbenchViews["webviewView"] {
  const slots = new Map<string, ViewSlot>();
  return (viewId, handlers) => {
    let slot = slots.get(viewId);
    if (!slot) {
      slot = {
        dist: vscode.Uri.joinPath(extensionUri, "dist", "markdown"),
        handlers: undefined,
        live: undefined,
        detach: undefined,
      };
      slots.set(viewId, slot);
      registerProvider(viewId, slot);
    }
    const current = slot;
    current.handlers = handlers;
    setReady(viewId, true);
    if (current.live) {
      handOver(current, current.live);
    }
    return () => {
      if (current.handlers !== handlers) {
        return;
      }
      current.detach?.();
      current.detach = undefined;
      current.handlers = undefined;
      setReady(viewId, false);
      // VS Code skips setting HTML equal to the current HTML, so a provider
      // registered again would keep the stopped one's page, which never
      // repeats its first message. A blank page makes the next HTML load.
      if (current.live) {
        current.live.webview.html = "";
      }
    };
  };
}

/** The view's title actions show while a plugin provides it (`viewTitleWhen`). */
function setReady(viewId: string, isReady: boolean): void {
  void vscode.commands.executeCommand(
    "setContext",
    viewReadyContext(viewId),
    isReady || undefined,
  );
}

function registerProvider(viewId: string, slot: ViewSlot): void {
  vscode.window.registerWebviewViewProvider(
    viewId,
    {
      resolveWebviewView(view) {
        view.webview.options = {
          enableScripts: true,
          localResourceRoots: [slot.dist],
        };
        slot.live = view;
        view.onDidDispose(() => {
          if (slot.live === view) {
            slot.live = undefined;
            slot.detach = undefined;
          }
        });
        handOver(slot, view);
      },
    },
    { webviewOptions: { retainContextWhenHidden: false } },
  );
}

function handOver(slot: ViewSlot, view: vscode.WebviewView): void {
  slot.detach?.();
  slot.detach = undefined;
  if (!slot.handlers) {
    return;
  }
  const attached = attachWebviewView(bareView(view, slot.dist));
  slot.detach = attached.detach;
  slot.handlers.resolve(attached.view);
}

function bareView(view: vscode.WebviewView, dist: vscode.Uri): BareWebviewView {
  return {
    get visible() {
      return view.visible;
    },
    onDidChangeVisibility: (listener) =>
      listen(view.onDidChangeVisibility(() => listener(view.visible))),
    onDispose: (listener) => listen(view.onDidDispose(listener)),
    webview: vscodianWebview(view.webview, dist),
  };
}
