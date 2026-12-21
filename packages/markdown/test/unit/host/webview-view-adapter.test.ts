import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as Adapter from "../../../src/host/webview-view-adapter";
import type {
  VSCodianWebviewView,
  WebviewViewHandlers,
} from "../../../src/shared/host";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of webview views, against a stand-in VS Code that
// keeps the providers registered and resolves views when a test says so.

function emitter<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    event: (listener: (value: T) => void) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    fire: (value: T) => listeners.forEach((listener) => listener(value)),
  };
}

/** What VS Code shows: a view object whose page can be hidden, shown and spoken from. */
function vscodeView() {
  const visibility = emitter<void>();
  const disposal = emitter<void>();
  const messages = emitter<unknown>();
  const posted: unknown[] = [];
  const view = {
    visible: true,
    onDidChangeVisibility: visibility.event,
    onDidDispose: disposal.event,
    webview: {
      options: {} as unknown,
      html: "",
      cspSource: "vscode-webview://csp",
      asWebviewUri: (uri: { path: string }) => ({
        toString: () => `vscode-webview://${uri.path}`,
      }),
      postMessage: async (message: unknown) => {
        posted.push(message);
        return true;
      },
      onDidReceiveMessage: messages.event,
    },
  };
  return {
    view,
    posted,
    setVisible(visible: boolean) {
      view.visible = visible;
      visibility.fire();
    },
    send: (message: unknown) => messages.fire(message),
    dispose: () => disposal.fire(),
  };
}

interface Provider {
  resolveWebviewView(view: unknown): void;
}

function loadAdapter() {
  const registered: { id: string; provider: Provider; options: unknown }[] = [];
  const contexts = new Map<string, unknown>();
  const vscode = {
    commands: {
      executeCommand: async (command: string, key: string, value: unknown) => {
        if (command === "setContext") {
          contexts.set(key, value);
        }
      },
    },
    Uri: {
      joinPath: (base: { path: string }, ...parts: string[]) => ({
        path: [base.path, ...parts].join("/"),
      }),
    },
    window: {
      registerWebviewViewProvider: (
        id: string,
        provider: Provider,
        options: unknown,
      ) => {
        registered.push({ id, provider, options });
        return { dispose() {} };
      },
    },
  };
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    const { createWebviewViews } =
      require("../../../src/host/webview-view-adapter.ts") as typeof Adapter;
    return {
      webviewView: createWebviewViews({ path: "/extension" } as never),
      registered,
      contexts,
      /** VS Code shows the view registered as `id`. */
      resolve(id: string, shown = vscodeView()) {
        registered
          .find((entry) => entry.id === id)!
          .provider.resolveWebviewView(shown.view);
        return shown;
      },
    };
  } finally {
    loader._load = originalLoad;
  }
}

/** Handlers that record what their views say, in order. */
function recorder() {
  const views: VSCodianWebviewView[] = [];
  const events: string[] = [];
  const handlers: WebviewViewHandlers = {
    resolve(view) {
      const index = views.push(view);
      view.onPageReady(() => events.push(`${index}: page`));
      view.webview.onMessage((message) =>
        events.push(`${index}: message ${message}`),
      );
      view.onDidChangeVisibility((visible) =>
        events.push(`${index}: visible ${visible}`),
      );
      view.onDispose(() => events.push(`${index}: disposed`));
      view.webview.setHTML(
        `<script src="${view.webview.asset("webview/pane.js")}"></script>`,
      );
    },
  };
  return { views, events, handlers };
}

const VIEW = "vscodian.markdown.pane";

test("registering a webview view loads nothing until VS Code shows it", () => {
  const adapter = loadAdapter();
  const { views, handlers } = recorder();
  adapter.webviewView(VIEW, handlers);
  assert.deepEqual(
    adapter.registered.map(({ id, options }) => ({ id, options })),
    [
      {
        id: VIEW,
        options: { webviewOptions: { retainContextWhenHidden: false } },
      },
    ],
  );
  assert.equal(views.length, 0);
});

test("a resolved view runs scripts from dist/markdown only and carries messages both ways", () => {
  const adapter = loadAdapter();
  const { views, events, handlers } = recorder();
  adapter.webviewView(VIEW, handlers);
  const shown = adapter.resolve(VIEW);
  assert.deepEqual(shown.view.webview.options, {
    enableScripts: true,
    localResourceRoots: [{ path: "/extension/dist/markdown" }],
  });
  assert.equal(
    shown.view.webview.html,
    '<script src="vscode-webview:///extension/dist/markdown/webview/pane.js"></script>',
  );
  assert.equal(views[0]!.webview.cspSource, "vscode-webview://csp");
  shown.send("ready");
  shown.send("view");
  views[0]!.webview.post("snapshot");
  assert.deepEqual(shown.posted, ["snapshot"]);
  assert.deepEqual(events, ["1: page", "1: message ready", "1: message view"]);
});

test("a view hidden and shown again announces its new page", () => {
  const adapter = loadAdapter();
  const { views, events, handlers } = recorder();
  adapter.webviewView(VIEW, handlers);
  const shown = adapter.resolve(VIEW);
  shown.send("ready");
  shown.setVisible(false);
  shown.setVisible(true);
  shown.send("ready");
  assert.equal(views.length, 1);
  assert.deepEqual(events, [
    "1: page",
    "1: message ready",
    "1: visible false",
    "1: visible true",
    "1: page",
    "1: message ready",
  ]);
});

test("a disposed view is followed by a new view object on the next resolve", () => {
  const adapter = loadAdapter();
  const { views, events, handlers } = recorder();
  adapter.webviewView(VIEW, handlers);
  const first = adapter.resolve(VIEW);
  first.send("ready");
  first.dispose();
  const second = adapter.resolve(VIEW);
  second.send("ready");
  assert.equal(views.length, 2);
  assert.notEqual(views[0], views[1]);
  assert.deepEqual(events, [
    "1: page",
    "1: message ready",
    "1: disposed",
    "2: page",
    "2: message ready",
  ]);
});

test("a provider registered again is handed the view already showing", () => {
  const adapter = loadAdapter();
  const before = recorder();
  const stop = adapter.webviewView(VIEW, before.handlers);
  const shown = adapter.resolve(VIEW);
  shown.send("ready");
  const html = shown.view.webview.html;
  void stop();
  assert.equal(shown.view.webview.html, "");
  const after = recorder();
  adapter.webviewView(VIEW, after.handlers);
  assert.equal(shown.view.webview.html, html);
  shown.send("ready");
  assert.equal(adapter.registered.length, 1);
  assert.deepEqual(before.events, ["1: page", "1: message ready"]);
  assert.deepEqual(after.events, ["1: page", "1: message ready"]);
});

test("a view shown while no provider is attached resolves when one attaches", () => {
  const adapter = loadAdapter();
  const first = recorder();
  void adapter.webviewView(VIEW, first.handlers)();
  const shown = adapter.resolve(VIEW);
  assert.equal(first.views.length, 0);
  const second = recorder();
  adapter.webviewView(VIEW, second.handlers);
  shown.send("ready");
  assert.deepEqual(second.events, ["1: page", "1: message ready"]);
});

test("a provided view's ready key is set while a plugin provides it", () => {
  const adapter = loadAdapter();
  const stop = adapter.webviewView(VIEW, recorder().handlers);
  assert.equal(adapter.contexts.get(`${VIEW}.ready`), true);
  void stop();
  assert.equal(adapter.contexts.get(`${VIEW}.ready`), undefined);
});
