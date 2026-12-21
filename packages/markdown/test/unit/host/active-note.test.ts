import test from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as WorkbenchService from "../../../src/host/services/workbench";
import { forgetModules } from "../../support/module-cache";

// The VS Code adapter of ActiveEditor.note() and pdf(), against stand-in tab inputs.

class TabInputText {
  constructor(readonly uri: { path: string; toString(): string }) {}
}

class TabInputCustom {
  constructor(
    readonly uri: { path: string; toString(): string },
    readonly viewType = "vscodian.markdown.editor",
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

function activeEditorOf(input: unknown) {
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
  return createActiveEditor();
}

function noteOf(input: unknown): string | undefined {
  return activeEditorOf(input).note();
}

function pdfOf(input: unknown): string | undefined {
  return activeEditorOf(input).pdf();
}

test("note() accepts an on-disk .md tab in the text editor", () => {
  const uri = "file:///vault/deck.md";
  assert.equal(noteOf(new TabInputText(fileUri(uri))), uri);
});

test("note() accepts an on-disk .markdown tab in the text editor", () => {
  const uri = "file:///vault/deck.markdown";
  assert.equal(noteOf(new TabInputText(fileUri(uri))), uri);
});

test("note() accepts an on-disk .markdown tab in VSCodian", () => {
  const uri = "file:///vault/deck.markdown";
  assert.equal(noteOf(new TabInputCustom(fileUri(uri))), uri);
});

test("note() still accepts an on-disk .md tab in VSCodian", () => {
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

test("pdf() is the PDF in the viewer, the text editor or another custom editor", () => {
  const uri = "file:///vault/papers/a%20b.pdf";
  assert.equal(
    pdfOf(new TabInputCustom(fileUri(uri), "vscodian.pdf.viewer")),
    uri,
  );
  assert.equal(pdfOf(new TabInputCustom(fileUri(uri), "other.viewer")), uri);
  assert.equal(pdfOf(new TabInputText(fileUri(uri))), uri);
});

test("pdf() accepts .PDF regardless of case", () => {
  const uri = "file:///vault/Paper.PDF";
  assert.equal(pdfOf(new TabInputCustom(fileUri(uri))), uri);
});

test("pdf() ignores a note, another file, a tab that is not an editor and no tab", () => {
  assert.equal(
    pdfOf(new TabInputText(fileUri("file:///vault/deck.md"))),
    undefined,
  );
  assert.equal(
    pdfOf(new TabInputText(fileUri("file:///vault/pdf.txt"))),
    undefined,
  );
  assert.equal(
    pdfOf(new TabInputText(fileUri("file:///vault/a.pdf.md"))),
    undefined,
  );
  assert.equal(
    pdfOf(new TabInputWebview(fileUri("file:///vault/a.pdf"))),
    undefined,
  );
  assert.equal(pdfOf(undefined), undefined);
});

test("a PDF tab is not a note, and a note tab is not a PDF", () => {
  const pdf = new TabInputCustom(fileUri("file:///vault/a.pdf"));
  const note = new TabInputCustom(fileUri("file:///vault/a.md"));
  assert.equal(noteOf(pdf), undefined);
  assert.equal(pdfOf(note), undefined);
});
