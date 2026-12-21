import * as vscode from "vscode";
import type { Disposer } from "@workshop/core";
import type { VSCodianPanel, VSCodianWebview } from "../shared/host";

/** One webview panel per view type, independent of any Markdown document. */
export function createVSCodianPanel(
  extensionUri: vscode.Uri,
): (viewType: string, title: string) => VSCodianPanel {
  const open = new Map<string, vscode.WebviewPanel>();
  return (viewType, title) => {
    const existing = open.get(viewType);
    if (existing) {
      existing.reveal(vscode.ViewColumn.Active);
      return wrap(existing, extensionUri);
    }
    const panel = vscode.window.createWebviewPanel(
      viewType,
      title,
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: false,
        localResourceRoots: [
          vscode.Uri.joinPath(extensionUri, "dist", "markdown"),
        ],
      },
    );
    open.set(viewType, panel);
    panel.onDidDispose(() => open.delete(viewType));
    return wrap(panel, extensionUri);
  };
}

function wrap(
  panel: vscode.WebviewPanel,
  extensionUri: vscode.Uri,
): VSCodianPanel {
  const dist = vscode.Uri.joinPath(extensionUri, "dist", "markdown");
  return {
    reveal: () => panel.reveal(vscode.ViewColumn.Active),
    setTitle: (title) => {
      panel.title = title;
    },
    get visible() {
      return panel.visible;
    },
    onDidChangeVisibility: (listener) =>
      listen(
        panel.onDidChangeViewState((event) =>
          listener(event.webviewPanel.visible),
        ),
      ),
    onDispose: (listener) => listen(panel.onDidDispose(listener)),
    dispose: () => panel.dispose(),
    webview: vscodianWebview(panel.webview, dist),
  };
}

/** A panel's or a view's page, with assets served from `dist`. */
export function vscodianWebview(
  webview: vscode.Webview,
  dist: vscode.Uri,
): VSCodianWebview {
  return {
    cspSource: webview.cspSource,
    asset: (relative) =>
      webview.asWebviewUri(vscode.Uri.joinPath(dist, relative)).toString(),
    setHTML: (html) => {
      webview.html = html;
    },
    post: (message) => {
      void webview.postMessage(message);
    },
    onMessage: (listener) => listen(webview.onDidReceiveMessage(listener)),
  };
}

export function listen(subscription: vscode.Disposable): Disposer {
  return () => subscription.dispose();
}
