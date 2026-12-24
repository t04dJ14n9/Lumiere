import assert from "node:assert/strict";
import test from "node:test";
import { createRoot } from "@workshop/core";
import { marpHost } from "../../../src/plugins/marp/host";
import { MARKDOWN_EDITOR } from "../../../src/shared/editor-provider";
import { provideHostServices } from "../../../src/shared/host";
import type { HostDocument, PanelPort } from "../../../src/shared/host";
import { contributionId } from "../../../src/shared/setting-schema";
import { fakeDocument, fakeHost } from "../../support/vscode-fake";

const DECK = "---\nmarp: true\n---\n\n# Slide\n";
const NOTE = "file:///vault/deck.md";
const MARKDOWN_NOTE = "file:///vault/deck.markdown";
const OTHER = "file:///vault/other.md";

interface StartOptions {
  mode?: "workbench" | "textEditor";
  panel?: { uri: string; text: string };
  /** A VSCodian panel in another group; not `editors.active()`. */
  otherPanel?: { uri: string; text: string };
  textEditor?: { uri: string; text: string };
  kept?: string[];
}

async function start(options: StartOptions = {}) {
  const executed: unknown[][] = [];
  const errors: string[] = [];
  const informs: string[] = [];
  const applied: { uri: string; text: string }[] = [];
  let kept = [...(options.kept ?? [])];
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const documents = new Map<string, HostDocument>();
  const addDocument = (uri: string, text: string) => {
    const document = fakeDocument({
      id: uri,
      uri,
      getText: () => text,
    });
    documents.set(uri, document);
    return document;
  };
  if (options.panel) {
    addDocument(options.panel.uri, options.panel.text);
  }
  if (options.otherPanel) {
    addDocument(options.otherPanel.uri, options.otherPanel.text);
  }
  if (options.textEditor) {
    addDocument(options.textEditor.uri, options.textEditor.text);
  }
  const asPanel = (note?: { uri: string; text: string }) =>
    note
      ? ({ document: documents.get(note.uri) } as unknown as PanelPort)
      : undefined;
  const panel = asPanel(options.panel);
  const otherPanel = asPanel(options.otherPanel);
  const openModeReads: (string | undefined)[] = [];
  const host = fakeHost({
    settings: {
      get: <T>(key: string, fallback: T, resource?: string): T => {
        if (key !== "marp.open") {
          return fallback;
        }
        openModeReads.push(resource);
        return (options.mode ?? fallback) as T;
      },
    },
    storage: {
      get: <T>(key: string, fallback: T): T =>
        (key === "marp.keep" ? kept : fallback) as T,
      update: async (key, value) => {
        if (key === "marp.keep" && Array.isArray(value)) {
          kept = value.filter(
            (item): item is string => typeof item === "string",
          );
        }
      },
    },
    hostCommands: {
      register: (id, run) => {
        handlers.set(id, run);
        return () => {
          handlers.delete(id);
        };
      },
      execute: async (id, ...args) => {
        executed.push([id, ...args]);
        return undefined;
      },
    },
    dialogs: {
      error: (message) => {
        errors.push(message);
      },
      inform: (message) => {
        informs.push(message);
      },
    },
    activeEditor: {
      closeSiblingTabs: async (uri, keep) => {
        executed.push(["closeSiblingTabs", uri, keep]);
      },
      note: () => options.textEditor?.uri ?? options.panel?.uri,
      textEditor: (uri) =>
        options.textEditor && uri === options.textEditor.uri
          ? { text: options.textEditor.text, selection: "" }
          : undefined,
    },
    hostDocuments: {
      text: (uri) =>
        uri === options.textEditor?.uri ? options.textEditor.text : undefined,
      open: async (uri) => {
        const document = documents.get(uri);
        if (!document) {
          throw new Error(`No open document for ${uri}`);
        }
        return document;
      },
      apply: async (document) => {
        applied.push({ uri: document.uri, text: document.getText() });
        return true;
      },
    },
    extensions: { isInstalled: () => true },
    workspace: {
      revealTextEditor: async (uri) => {
        executed.push(["reveal", uri]);
      },
    },
  });
  const root = createRoot();
  provideHostServices(root, host);
  root.provide("editors", {
    all: () => [panel, otherPanel].filter((item) => item !== undefined),
    active: () => panel,
  } as never);
  root.plugin(marpHost);
  await root.settled();
  await flush();
  return {
    root,
    handlers,
    executed,
    errors,
    informs,
    applied,
    kept: () => kept,
    openModeReads,
    panel,
  };
}

async function flush(): Promise<void> {
  for (let tick = 0; tick < 20; tick += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function runCommand(
  h: Awaited<ReturnType<typeof start>>,
  localId: string,
): Promise<void> {
  const run = h.handlers.get(contributionId(localId));
  assert.ok(run, `missing command ${localId}`);
  run();
  await flush();
}

function contextValue(executed: unknown[][], expected: boolean): boolean {
  for (let index = executed.length - 1; index >= 0; index -= 1) {
    const call = executed[index];
    if (call?.[0] === "setContext" && call[1] === contributionId("isMarp")) {
      return call[2] === expected;
    }
  }
  return false;
}

test("Keep remembers a deck open in the text editor when marp.open is textEditor", async (t) => {
  const h = await start({
    mode: "textEditor",
    textEditor: { uri: NOTE, text: DECK },
  });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.keepInWorkshop");
  assert.deepEqual(h.kept(), [NOTE]);
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", NOTE, MARKDOWN_EDITOR.viewType]],
  );
  assert.deepEqual(
    h.executed.filter((call) => call[0] !== "setContext"),
    [
      ["vscode.openWith", NOTE, MARKDOWN_EDITOR.viewType],
      ["closeSiblingTabs", NOTE, "vscodian"],
    ],
  );
  assert.deepEqual(h.informs, ["This deck stays in VSCodian."]);
  assert.deepEqual(h.errors, []);
});

test("Keep remembers a *.markdown deck open in the text editor when marp.open is textEditor", async (t) => {
  const h = await start({
    mode: "textEditor",
    textEditor: { uri: MARKDOWN_NOTE, text: DECK },
  });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.keepInWorkshop");
  assert.deepEqual(h.kept(), [MARKDOWN_NOTE]);
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", MARKDOWN_NOTE, MARKDOWN_EDITOR.viewType]],
  );
  assert.deepEqual(h.informs, ["This deck stays in VSCodian."]);
  assert.deepEqual(h.errors, []);
});

test("a kept *.markdown deck opened in VSCodian is not sent back to the text editor", async (t) => {
  const h = await start({
    mode: "textEditor",
    textEditor: { uri: MARKDOWN_NOTE, text: DECK },
  });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.keepInWorkshop");
  const panel = {
    document: fakeDocument({
      id: MARKDOWN_NOTE,
      uri: MARKDOWN_NOTE,
      getText: () => DECK,
    }),
  } as unknown as PanelPort;
  h.root.emit("editor/opened", panel);
  await flush();
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", MARKDOWN_NOTE, MARKDOWN_EDITOR.viewType]],
  );
});

test("textEditor mode still redirects an unkept *.markdown deck that opens in VSCodian", async (t) => {
  const h = await start({ mode: "textEditor" });
  t.after(() => h.root.dispose());
  const panel = {
    document: fakeDocument({
      id: MARKDOWN_NOTE,
      uri: MARKDOWN_NOTE,
      getText: () => DECK,
    }),
  } as unknown as PanelPort;
  h.root.emit("editor/opened", panel);
  await flush();
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", MARKDOWN_NOTE, "default"]],
  );
});

test("a kept deck opened in VSCodian is not sent back to the text editor", async (t) => {
  const h = await start({
    mode: "textEditor",
    textEditor: { uri: NOTE, text: DECK },
  });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.keepInWorkshop");
  const panel = {
    document: fakeDocument({
      id: NOTE,
      uri: NOTE,
      getText: () => DECK,
    }),
  } as unknown as PanelPort;
  h.root.emit("editor/opened", panel);
  await flush();
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", NOTE, MARKDOWN_EDITOR.viewType]],
  );
});

test("textEditor mode still redirects an unkept deck that opens in VSCodian", async (t) => {
  const h = await start({ mode: "textEditor" });
  t.after(() => h.root.dispose());
  const panel = {
    document: fakeDocument({
      id: NOTE,
      uri: NOTE,
      getText: () => DECK,
    }),
  } as unknown as PanelPort;
  h.root.emit("editor/opened", panel);
  await flush();
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", NOTE, "default"]],
  );
});

test("workbench mode leaves a deck in VSCodian", async (t) => {
  const h = await start({ mode: "workbench" });
  t.after(() => h.root.dispose());
  const panel = {
    document: fakeDocument({
      id: NOTE,
      uri: NOTE,
      getText: () => DECK,
    }),
  } as unknown as PanelPort;
  h.root.emit("editor/opened", panel);
  await flush();
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [],
  );
});

test("an already-kept deck is not redirected when marp.open is textEditor", async (t) => {
  const h = await start({ mode: "textEditor", kept: [NOTE] });
  t.after(() => h.root.dispose());
  const panel = {
    document: fakeDocument({
      id: NOTE,
      uri: NOTE,
      getText: () => DECK,
    }),
  } as unknown as PanelPort;
  h.root.emit("editor/opened", panel);
  await flush();
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [],
  );
});

test("Keep, preview, export and toggle target the text-editor note", async (t) => {
  const h = await start({
    mode: "textEditor",
    textEditor: { uri: NOTE, text: DECK },
    otherPanel: { uri: OTHER, text: "# Other\n" },
  });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.preview");
  await runCommand(h, "marp.export");
  await runCommand(h, "marp.toggle");
  await runCommand(h, "marp.keepInWorkshop");
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "markdown.showPreviewToSide"),
    [["markdown.showPreviewToSide", NOTE]],
  );
  assert.deepEqual(
    h.executed.filter(
      (call) => call[0] === "reveal" || call[0] === "markdown.marp.export",
    ),
    [["reveal", NOTE], ["markdown.marp.export"]],
  );
  assert.deepEqual(
    h.applied.map((item) => item.uri),
    [NOTE],
  );
  assert.deepEqual(h.kept(), [NOTE]);
  assert.deepEqual(h.errors, []);
});

test("Keep, preview, export and toggle still target the active VSCodian panel", async (t) => {
  const h = await start({
    mode: "workbench",
    panel: { uri: NOTE, text: DECK },
    textEditor: { uri: OTHER, text: "# Other\n" },
  });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.preview");
  await runCommand(h, "marp.export");
  await runCommand(h, "marp.toggle");
  await runCommand(h, "marp.keepInWorkshop");
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "markdown.showPreviewToSide"),
    [["markdown.showPreviewToSide", NOTE]],
  );
  assert.deepEqual(
    h.executed.filter(
      (call) => call[0] === "reveal" || call[0] === "markdown.marp.export",
    ),
    [["reveal", NOTE], ["markdown.marp.export"]],
  );
  assert.deepEqual(
    h.applied.map((item) => item.uri),
    [NOTE],
  );
  assert.deepEqual(h.kept(), [NOTE]);
  assert.deepEqual(
    h.executed.filter((call) => call[0] === "vscode.openWith"),
    [["vscode.openWith", NOTE, MARKDOWN_EDITOR.viewType]],
  );
  assert.deepEqual(h.errors, []);
});

test("Keep errors when no Markdown note is active", async (t) => {
  const h = await start({ mode: "textEditor" });
  t.after(() => h.root.dispose());
  await runCommand(h, "marp.keepInWorkshop");
  assert.deepEqual(h.errors, ["Open a Marp deck to keep it in VSCodian."]);
  assert.deepEqual(h.kept(), []);
});

test("isMarp is true for a deck in the text editor", async (t) => {
  const h = await start({
    mode: "textEditor",
    textEditor: { uri: NOTE, text: DECK },
  });
  t.after(() => h.root.dispose());
  assert.equal(contextValue(h.executed, true), true);
});

test("isMarp follows the active VSCodian panel, not a text editor in another group", async (t) => {
  const h = await start({
    mode: "workbench",
    panel: { uri: NOTE, text: DECK },
    textEditor: { uri: OTHER, text: "# Other\n" },
  });
  t.after(() => h.root.dispose());
  assert.equal(contextValue(h.executed, true), true);
});

test("marp.open is read for the folder of the opened note", async (t) => {
  const h = await start({ panel: { uri: NOTE, text: DECK } });
  t.after(() => h.root.dispose());
  h.root.emit("editor/opened", h.panel as never);
  await flush();
  assert.deepEqual(h.openModeReads, [NOTE]);
});
