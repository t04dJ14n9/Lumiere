import type { Disposer } from "@workshop/core";
import type { VSCodianWebviewView } from "./workbench";

/** A webview view as the host shows it, before pages are told apart. */
export type BareWebviewView = Omit<VSCodianWebviewView, "onPageReady">;

/**
 * One consumer's handle on `bare`, with `onPageReady`. A page counts as new
 * once the handle exists, once HTML is set, and once the view turns visible
 * from hidden; its first message is then the handshake. `detach`, and the
 * view's disposal, drop every listener added through the handle, so a later
 * consumer of the same view starts clean.
 */
export function attachWebviewView(bare: BareWebviewView): {
  view: VSCodianWebviewView;
  detach(): void;
} {
  const ready = listeners<[]>();
  const messages = listeners<[unknown]>();
  const visibility = listeners<[boolean]>();
  const disposal = listeners<[]>();
  let isNewPage = true;
  let wasVisible = bare.visible;
  const stops: Disposer[] = [
    bare.onDidChangeVisibility((visible) => {
      if (visible && !wasVisible) {
        isNewPage = true;
      }
      wasVisible = visible;
      visibility.fire(visible);
    }),
    bare.webview.onMessage((message) => {
      if (isNewPage) {
        isNewPage = false;
        ready.fire();
      }
      messages.fire(message);
    }),
    bare.onDispose(() => {
      disposal.fire();
      detach();
    }),
  ];
  const view: VSCodianWebviewView = {
    get visible() {
      return bare.visible;
    },
    onDidChangeVisibility: visibility.add,
    onPageReady: ready.add,
    onDispose: disposal.add,
    webview: {
      cspSource: bare.webview.cspSource,
      asset: (relative) => bare.webview.asset(relative),
      setHTML: (html) => {
        isNewPage = true;
        bare.webview.setHTML(html);
      },
      post: (message) => bare.webview.post(message),
      onMessage: messages.add,
    },
  };
  function detach(): void {
    for (const stop of stops.splice(0)) {
      void stop();
    }
    for (const set of [ready, messages, visibility, disposal]) {
      set.clear();
    }
  }
  return { view, detach };
}

function listeners<Args extends unknown[]>() {
  const set = new Set<(...args: Args) => void>();
  return {
    add(listener: (...args: Args) => void): Disposer {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    fire(...args: Args) {
      for (const listener of [...set]) {
        listener(...args);
      }
    },
    clear: () => set.clear(),
  };
}
