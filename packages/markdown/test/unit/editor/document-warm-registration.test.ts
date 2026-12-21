import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as DocumentWarm from "../../../src/host/document-warm";
import { gateBackgroundWarm } from "../../../src/host/document-warm-core";
import { forgetModules } from "../../support/module-cache";

type Mode = "auto" | "on" | "off";
type Scope = { toString(): string } | null | undefined;

const WARM_KEY = "vscodian.markdown.editor.warmTextDocument";

/** `document-warm.ts` loaded against a fake `vscode`, as the VS Code host runs it. */
function loadDocumentWarm(vscode: unknown) {
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../../src/host/document-warm.ts") as typeof DocumentWarm;
  } finally {
    loader._load = originalLoad;
  }
}

function fakeVscode(options: {
  appName: string;
  folders: string[];
  setting: (scope: Scope) => Mode;
}) {
  const log = {
    watchers: 0,
    disposedWatchers: 0,
    gitLookups: 0,
    opened: [] as string[],
    scopes: [] as Scope[],
    created: [] as ((uri: { toString(): string }) => void)[],
    configurationChanged: [] as ((event: unknown) => void)[],
  };
  const parseUri = (raw: string) => {
    const url = new URL(raw);
    return {
      scheme: url.protocol.slice(0, -1),
      path: decodeURIComponent(url.pathname),
      toString: () => url.href,
    };
  };
  const listenerHandle = () => ({ dispose() {} });
  const vscode = {
    env: { appName: options.appName },
    Uri: { parse: parseUri },
    Disposable: {
      from: (...items: { dispose(): void }[]) => ({
        dispose() {
          for (const item of items) {
            item.dispose();
          }
        },
      }),
    },
    extensions: {
      getExtension: () => {
        log.gitLookups++;
        return undefined;
      },
    },
    workspace: {
      textDocuments: [],
      workspaceFolders: options.folders.map((folder) => ({
        uri: parseUri(folder),
      })),
      createFileSystemWatcher: () => {
        log.watchers++;
        return {
          onDidCreate: (listener: (uri: { toString(): string }) => void) => {
            log.created.push(listener);
            return listenerHandle();
          },
          onDidChange: () => listenerHandle(),
          dispose() {
            log.disposedWatchers++;
          },
        };
      },
      onDidOpenTextDocument: () => listenerHandle(),
      onDidCreateFiles: () => listenerHandle(),
      onDidChangeConfiguration: (listener: (event: unknown) => void) => {
        log.configurationChanged.push(listener);
        return listenerHandle();
      },
      onDidChangeWorkspaceFolders: () => listenerHandle(),
      getConfiguration: (_section: string, scope?: Scope) => {
        log.scopes.push(scope);
        return {
          get: (key: string, fallback: unknown) =>
            key === "editor.warmTextDocument"
              ? options.setting(scope)
              : fallback,
        };
      },
      openTextDocument: async (uri: { toString(): string }) => {
        log.opened.push(uri.toString());
        return {};
      },
    },
  };
  return { vscode, log };
}

/** A configuration change to `section` (the warm setting by default) reaches the fake's listeners. */
function changeConfiguration(
  log: { configurationChanged: unknown[] },
  section = WARM_KEY,
) {
  for (const listener of log.configurationChanged as ((
    event: unknown,
  ) => void)[]) {
    listener({ affectsConfiguration: (name: string) => name === section });
  }
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("outside Cursor with every scope on auto, no watcher is created and no Git extension is looked up", () => {
  const { vscode, log } = fakeVscode({
    appName: "Visual Studio Code",
    folders: ["file:///repo/"],
    setting: () => "auto",
  });
  const { registerDocumentWarm } = loadDocumentWarm(vscode);
  const subscription = registerDocumentWarm();
  assert.equal(log.watchers, 0);
  assert.equal(log.gitLookups, 0);
  subscription.dispose();
});

test("the setting is read with null for no resource, which VS Code takes as any resource", () => {
  const { vscode, log } = fakeVscode({
    appName: "Visual Studio Code",
    folders: ["file:///repo/"],
    setting: () => "auto",
  });
  const { registerDocumentWarm } = loadDocumentWarm(vscode);
  const subscription = registerDocumentWarm();
  assert.equal(log.scopes[0], null);
  assert.ok(
    log.scopes.every((scope) => scope !== undefined),
    "an undefined scope logs VS Code's resource-scope warning",
  );
  subscription.dispose();
});

test("in Cursor, background warming starts with the watcher and the Git lookup, with no configuration listener", () => {
  const { vscode, log } = fakeVscode({
    appName: "Cursor",
    folders: ["file:///repo/"],
    setting: () => "auto",
  });
  const { registerDocumentWarm } = loadDocumentWarm(vscode);
  const subscription = registerDocumentWarm();
  assert.equal(log.watchers, 1);
  assert.equal(log.gitLookups, 1);
  assert.equal(log.configurationChanged.length, 0);
  subscription.dispose();
});

test("outside Cursor, a note in a folder that sets on is warmed, and a note in a folder on auto is not", async () => {
  const { vscode, log } = fakeVscode({
    appName: "Visual Studio Code",
    folders: ["file:///repo-a/", "file:///repo-b/"],
    setting: (scope) =>
      scope?.toString().startsWith("file:///repo-a/") ? "on" : "auto",
  });
  const { registerDocumentWarm } = loadDocumentWarm(vscode);
  registerDocumentWarm();
  assert.equal(log.watchers, 1);
  for (const created of log.created) {
    created(vscode.Uri.parse("file:///repo-a/note.md"));
    created(vscode.Uri.parse("file:///repo-b/note.md"));
  }
  await settle();
  assert.deepEqual(log.opened, ["file:///repo-a/note.md"]);
});

test("outside Cursor, turning the setting on starts background warming and turning it off stops it", () => {
  let mode: Mode = "auto";
  const { vscode, log } = fakeVscode({
    appName: "Visual Studio Code",
    folders: ["file:///repo/"],
    setting: () => mode,
  });
  const { registerDocumentWarm } = loadDocumentWarm(vscode);
  const subscription = registerDocumentWarm();
  assert.equal(log.watchers, 0);
  mode = "on";
  changeConfiguration(log, "editor.fontSize");
  assert.equal(log.watchers, 0, "a change to another setting starts nothing");
  changeConfiguration(log);
  assert.equal(log.watchers, 1);
  mode = "auto";
  changeConfiguration(log);
  assert.equal(
    log.disposedWatchers,
    1,
    "the watcher is disposed when no scope is on",
  );
  changeConfiguration(log);
  assert.equal(log.watchers, 1, "a repeated change to auto starts nothing");
  subscription.dispose();
});

test("the background gate starts once when a scope turns on, stops when none is on, and stops once", () => {
  let anyOn = false;
  const signals: (() => void)[] = [];
  const events: string[] = [];
  let unsubscribed = 0;
  const stop = gateBackgroundWarm({
    appName: "Visual Studio Code",
    canWarmSomewhere: () => anyOn,
    start: () => {
      events.push("start");
      return () => {
        events.push("stop");
      };
    },
    onMayChange: (listener) => {
      signals.push(listener);
      return () => {
        unsubscribed++;
      };
    },
  });
  const signal = () => signals.forEach((listener) => listener());
  assert.deepEqual(events, []);
  anyOn = true;
  signal();
  signal();
  assert.deepEqual(events, ["start"], "a repeated signal does not start again");
  anyOn = false;
  signal();
  assert.deepEqual(events, ["start", "stop"]);
  anyOn = true;
  signal();
  assert.deepEqual(events, ["start", "stop", "start"]);
  stop();
  stop();
  assert.deepEqual(events, ["start", "stop", "start", "stop"]);
  assert.equal(unsubscribed, 1);
});

test("in Cursor the background gate starts at once and reads no setting and subscribes to nothing", () => {
  const events: string[] = [];
  const stop = gateBackgroundWarm({
    appName: "Cursor",
    canWarmSomewhere: () => {
      throw new Error("the setting is not read in Cursor");
    },
    start: () => {
      events.push("start");
      return () => {
        events.push("stop");
      };
    },
    onMayChange: () => {
      throw new Error("nothing is subscribed to in Cursor");
    },
  });
  assert.deepEqual(events, ["start"]);
  stop();
  assert.deepEqual(events, ["start", "stop"]);
});
