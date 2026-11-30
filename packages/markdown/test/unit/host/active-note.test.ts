import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as WorkbenchService from "../../../src/host/services/workbench";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of ActiveEditor.note(), against stand-in tab inputs.

class TabInputText {
  constructor(readonly uri: { path: string; toString(): string }) {}
}

class TabInputCustom {
  constructor(
    readonly uri: { path: string; toString(): string },
    readonly viewType = "lumiere.markdown.editor",
  ) {}
}

class TabInputWebview {
  constructor(readonly uri: { path: string; toString(): string }) {}
}

function fileUri(href: string): { path: string; toString(): string } {
  return { path: new URL(href).pathname, toString: () => href };
}

function loadWorkbench(vscode: unknown) {
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  forgetModules(require, "/src/host/", "/src/shared/");
  try {
    return require("../../../src/host/services/workbench.ts") as typeof WorkbenchService;
  } finally {
    loader._load = originalLoad;
  }
}

function noteOf(input: unknown): string | undefined {
  const { createActiveEditor } = loadWorkbench({
    TabInputText,
    TabInputCustom,
    window: {
      tabGroups: {
        activeTabGroup: { activeTab: input ? { input } : undefined },
        onDidChangeTabs: () => ({ dispose() {} }),
        onDidChangeTabGroups: () => ({ dispose() {} }),
      },
      onDidChangeTextEditorSelection: () => ({ dispose() {} }),
    },
  });
  return createActiveEditor().note();
}

test("note() accepts an on-disk .md tab in the text editor", () => {
  const uri = "file:///vault/deck.md";
  assert.equal(noteOf(new TabInputText(fileUri(uri))), uri);
});

test("note() accepts an on-disk .markdown tab in the text editor", () => {
  const uri = "file:///vault/deck.markdown";
  assert.equal(noteOf(new TabInputText(fileUri(uri))), uri);
});

test("note() accepts an on-disk .markdown tab in Lumiere", () => {
  const uri = "file:///vault/deck.markdown";
  assert.equal(noteOf(new TabInputCustom(fileUri(uri))), uri);
});

test("note() still accepts an on-disk .md tab in Lumiere", () => {
  const uri = "file:///vault/deck.md";
  assert.equal(noteOf(new TabInputCustom(fileUri(uri))), uri);
});

test("note() accepts .MD and .MARKDOWN regardless of case", () => {
  const md = "file:///vault/Deck.MD";
  const markdown = "file:///vault/Deck.MARKDOWN";
  assert.equal(noteOf(new TabInputText(fileUri(md))), md);
  assert.equal(noteOf(new TabInputText(fileUri(markdown))), markdown);
});

test("note() ignores a non-Markdown text tab", () => {
  assert.equal(
    noteOf(new TabInputText(fileUri("file:///vault/notes.txt"))),
    undefined,
  );
});

test("note() ignores a tab that is not a text or custom editor", () => {
  assert.equal(
    noteOf(new TabInputWebview(fileUri("file:///vault/deck.markdown"))),
    undefined,
  );
});

test("note() is undefined when no tab is active", () => {
  assert.equal(noteOf(undefined), undefined);
});
