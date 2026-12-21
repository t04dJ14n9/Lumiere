import { webviewHTML } from "../../../src/plugins/editor/webview-html";
import test, { beforeEach, type TestContext } from "node:test";
import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import type * as Reclaim from "../../../src/host/reclaim";
import type * as DocumentWarm from "../../../src/host/document-warm";
import type * as HostCommands from "../../../src/host/services/commands";
import type * as NativePlatform from "../../../src/host/api/native-platform";
import type * as CursorHandoff from "../../../src/host/cursor-handoff";
import type * as HostNavigation from "../../../src/host/navigation";
import type * as EditorPanels from "../../../src/host/editor-panels";
import type * as MarkdownAbsent from "../../../src/host/markdown-absent-on-disk";
import type { PanelShell, RevealPanel } from "../../../src/shared/host";
import type { Uri as NativeUri } from "vscode";
import {
  MARKDOWN_EDITOR,
  MARKDOWN_WORKSPACE_EDITOR_KEY,
} from "../../../src/shared/editor-provider";
import {
  confirmActiveEditor,
  handOffSelection,
  type HandoffSurface,
} from "../../../src/plugins/cursorBridge/handoff";

const { viewType } = MARKDOWN_EDITOR;
class Uri {
  static parse(value: string) {
    return new Uri(value);
  }
  static joinPath(base: Uri, ...parts: string[]) {
    return new Uri([base.toString(), ...parts].join("/"));
  }
  constructor(private readonly value: string) {}
  get scheme() {
    return new URL(this.value).protocol.slice(0, -1);
  }
  get path() {
    return decodeURIComponent(new URL(this.value).pathname);
  }
  toString() {
    return this.value;
  }
}
class TabInputText {
  constructor(readonly uri: Uri) {}
}
class Position {
  constructor(
    readonly line: number,
    readonly character: number,
  ) {}
}
class Range {
  constructor(
    readonly start: Position,
    readonly end: Position,
  ) {}
}
class Selection extends Range {
  constructor(
    readonly anchor: Position,
    readonly active: Position,
  ) {
    super(anchor, active);
  }
}
class TabInputCustom {
  constructor(
    readonly uri: Uri,
    readonly viewType: string,
  ) {}
}
class Emitter<T> {
  readonly listeners = new Set<(value: T) => void>();
  readonly event = (listener: (value: T) => void) => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };
  fire(value: T) {
    for (const listener of this.listeners) {
      listener(value);
    }
  }
}
interface Document {
  uri: Uri;
  isDirty: boolean;
  languageId?: string;
}
interface TextEditor {
  viewColumn?: number;
  visibleRanges?: Range[];
  document: Document & {
    version: number;
    getText(): string;
    positionAt(offset: number): Position;
    offsetAt?(position: Position): number;
  };
  selection: Range;
}
interface Tab {
  input: unknown;
  label: string;
  isDirty: boolean;
  isPreview: boolean;
  group: typeof group;
}
const group = {
  viewColumn: 1,
  tabs: [] as Tab[],
  activeTab: undefined as Tab | undefined,
};
const documents: Document[] = [];
const opened = new Emitter<Document>();
const changedFile = new Emitter<Uri>();
const createdFile = new Emitter<Uri>();
const createdFiles = new Emitter<{ files: Uri[] }>();
const tabsChanged = new Emitter<{
  opened: Tab[];
  changed: Tab[];
  closed: Tab[];
}>();
const selectionChanged = new Emitter<{
  textEditor: TextEditor;
  kind?: number;
}>();
const activeEditorChanged = new Emitter<TextEditor | undefined>();
const visibleRangesChanged = new Emitter<{ textEditor: TextEditor }>();
const warmed: string[] = [];
const commands: unknown[][] = [];
const scopes: { section: string; uri: string | undefined }[] = [];
const registeredProviders: {
  viewType: string;
  provider: unknown;
  options?: unknown;
}[] = [];
const settings = new Map<string, unknown>();
let beforeOpen: (() => Promise<void>) | undefined;
/** `workbench.editor.revealIfOpen`: showTextDocument reveals another group's tab. */
let revealIfOpen = false;
let afterCommand: (() => void | Promise<void>) | undefined;
let serial = 0;
let note: string;
const vscode = {
  Uri,
  TabInputText,
  TabInputCustom,
  Position,
  Range,
  Selection,
  ViewColumn: { Active: -1, Beside: -2, One: 1, Two: 2, Three: 3 },
  TextEditorSelectionChangeKind: { Keyboard: 1, Mouse: 2, Command: 3 },
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  Disposable: {
    from: (...subscriptions: { dispose(): unknown }[]) => ({
      dispose: () =>
        subscriptions.forEach((subscription) => subscription.dispose()),
    }),
  },
  env: { appName: "Cursor", uriScheme: "cursor" },
  extensions: { getExtension: () => undefined },
  workspace: {
    textDocuments: documents,
    isTrusted: true,
    getWorkspaceFolder: () => undefined,
    getConfiguration(section: string, uri?: Uri) {
      scopes.push({ section, uri: uri?.toString() });
      return {
        get(key: string, fallback?: unknown) {
          const setting = `${section}.${key}`;
          return (
            settings.get(`${setting}:${uri}`) ??
            settings.get(setting) ??
            fallback
          );
        },
      };
    },
    async openTextDocument(uri: Uri) {
      warmed.push(uri.toString());
      let document = documents.find(
        (candidate) => candidate.uri.toString() === uri.toString(),
      );
      if (!document) {
        document = { uri, isDirty: false, languageId: "plaintext" };
        documents.push(document);
        opened.fire(document);
      }
      await beforeOpen?.();
      return document;
    },
    onDidOpenTextDocument: opened.event,
    onDidCreateFiles: createdFiles.event,
    onDidChangeConfiguration: () => ({ dispose() {} }),
    onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
    fs: {
      async stat() {
        return { type: 1, ctime: 0, mtime: 0, size: 0 };
      },
    },
    createFileSystemWatcher: () => ({
      dispose() {},
      onDidChange: changedFile.event,
      onDidCreate: createdFile.event,
    }),
  },
  window: {
    onDidChangeTextEditorSelection: selectionChanged.event,
    onDidChangeActiveTextEditor: activeEditorChanged.event,
    onDidChangeTextEditorVisibleRanges: visibleRangesChanged.event,
    activeTextEditor: undefined as TextEditor | undefined,
    visibleTextEditors: [] as TextEditor[],
    /**
     * As VS Code opens a text editor: a new tab in the requested group (the
     * active one when no column is given), the note's text tab when that
     * group already has one, and with `workbench.editor.revealIfOpen` the
     * one in another group. `viewColumn: Active` is the same as omitting it.
     */
    async showTextDocument(
      document: TextEditor["document"],
      options: {
        selection?: Range;
        preview?: boolean;
        preserveFocus?: boolean;
        viewColumn?: number;
      },
    ) {
      const { tabGroups } = vscode.window;
      const requested = options.viewColumn;
      const wanted =
        requested === undefined || requested === vscode.ViewColumn.Active
          ? tabGroups.activeTabGroup
          : (tabGroups.all.find(
              (candidate) => candidate.viewColumn === requested,
            ) ?? tabGroups.activeTabGroup);
      const isNote = (tab: Tab) =>
        tab.input instanceof TabInputText &&
        tab.input.uri.toString() === document.uri.toString();
      const revealed = revealIfOpen
        ? tabGroups.all.find((candidate) => candidate.tabs.some(isNote))
        : undefined;
      const targetGroup = wanted.tabs.some(isNote)
        ? wanted
        : (revealed ?? wanted);
      let match = targetGroup.tabs.find(isNote);
      if (!match) {
        match = {
          input: new TabInputText(document.uri),
          label: document.uri.path.split("/").at(-1)!,
          isDirty: false,
          isPreview: false,
          group: targetGroup,
        };
        targetGroup.tabs.push(match);
        tabsChanged.fire({ opened: [match], changed: [], closed: [] });
      }
      const editor = {
        document,
        viewColumn: targetGroup.viewColumn,
        selection:
          options.selection ??
          new Range(new Position(0, 0), new Position(0, 0)),
      };
      vscode.window.activeTextEditor = editor;
      if (!options.preserveFocus) {
        targetGroup.activeTab = match;
        tabGroups.activeTabGroup = targetGroup;
      }
      return editor;
    },
    tabGroups: {
      all: [group],
      activeTabGroup: group,
      onDidChangeTabGroups: () => ({ dispose() {} }),
      onDidChangeTabs: tabsChanged.event,
      /** Like VS Code, throws for a tab that is no longer open. */
      async close(target: Tab | Tab[]) {
        for (const tab of Array.isArray(target) ? target : [target]) {
          const owner = vscode.window.tabGroups.all.find((candidate) =>
            candidate.tabs.includes(tab),
          );
          if (!owner) {
            throw new Error("Tab close: Invalid tab not found!");
          }
          assert.equal(
            tab.isDirty,
            false,
            "dirty tabs must survive the handoff",
          );
          owner.tabs = owner.tabs.filter((candidate) => candidate !== tab);
        }
      },
    },
    registerCustomEditorProvider(
      registeredViewType: string,
      provider: unknown,
      options?: unknown,
    ) {
      registeredProviders.push({
        viewType: registeredViewType,
        provider,
        options,
      });
      return { dispose() {} };
    },
  },
  languages: {
    async setTextDocumentLanguage(document: Document, languageId: string) {
      document.languageId = languageId;
      return document;
    },
  },
  commands: {
    async executeCommand(id: string, uri?: Uri, ...args: unknown[]) {
      if (uri === undefined) {
        commands.push([id]);
      } else {
        commands.push([id, uri.toString(), ...args]);
      }
      await afterCommand?.();
    },
  },
};

function loadHost() {
  const loader = Module as typeof Module & {
    _load(id: string, ...args: unknown[]): unknown;
  };
  const originalLoad = loader._load;
  loader._load = (id, ...args) =>
    id === "vscode" ? vscode : originalLoad.call(Module, id, ...args);
  const require = createRequire(import.meta.url);
  try {
    return {
      reclaim: require("../../../src/host/reclaim.ts") as typeof Reclaim,
      navigation:
        require("../../../src/host/navigation.ts") as typeof HostNavigation,
      warm: require("../../../src/host/document-warm.ts") as typeof DocumentWarm,
      commands:
        require("../../../src/host/services/commands.ts") as typeof HostCommands,
      api: require("../../../src/host/api/native-platform.ts") as typeof NativePlatform,
      cursorHandoff:
        require("../../../src/host/cursor-handoff.ts") as typeof CursorHandoff,
      editorPanels:
        require("../../../src/host/editor-panels.ts") as typeof EditorPanels,
      markdownAbsent:
        require("../../../src/host/markdown-absent-on-disk.ts") as typeof MarkdownAbsent,
    };
  } finally {
    loader._load = originalLoad;
  }
}
const host = loadHost();
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

beforeEach(() => {
  host.markdownAbsent.setMarkdownAbsentOnDiskForTests(() => false);
  note = `file:///vault/Note-${++serial}.md`;
  warmed.length = 0;
  commands.length = 0;
  documents.length = 0;
  scopes.length = 0;
  registeredProviders.length = 0;
  group.tabs = [];
  group.activeTab = undefined;
  group.viewColumn = 1;
  vscode.window.tabGroups.all = [group];
  vscode.window.tabGroups.activeTabGroup = group;
  vscode.window.activeTextEditor = undefined;
  vscode.window.visibleTextEditors = [];
  beforeOpen = undefined;
  revealIfOpen = false;
  afterCommand = undefined;
  vscode.env.appName = "Cursor";
  settings.clear();
  settings.set("workbench.editorAssociations", { "*.md": viewType });
  for (const emitter of [
    opened,
    changedFile,
    createdFile,
    createdFiles,
    tabsChanged,
    selectionChanged,
    activeEditorChanged,
    visibleRangesChanged,
  ]) {
    emitter.listeners.clear();
  }
});

function cursorTab(uri = note) {
  if (!documents.some((document) => document.uri.toString() === uri)) {
    documents.push({ uri: Uri.parse(uri), isDirty: true });
  }
  const tab: Tab = {
    input: undefined,
    label: Uri.parse(uri).path.split("/").at(-1)!,
    isDirty: true,
    isPreview: false,
    group,
  };
  group.tabs.push(tab);
  group.activeTab = tab;
  return tab;
}

const mirrorRange = {
  start: { line: 0, character: 0 },
  end: { line: 0, character: 1 },
};

/**
 * Hand the note off as Chat and Edit do: the text tab show() opens is the
 * claim's mirror. Text tabs the test made first are the reader's.
 */
async function openMirror(surface: HandoffSurface) {
  const claim = surface.claimMirror(note);
  await surface.show(await surface.open(note), mirrorRange, claim);
  return claim;
}

const isTextTab = (tab: Tab) => tab.input instanceof TabInputText;

function vscodianTab(uri = note) {
  const tab = cursorTab(uri);
  tab.input = new TabInputCustom(Uri.parse(uri), viewType);
  return tab;
}

/**
 * Cursor's Preview | Markdown switch and Reopen Editor With… replace the
 * active tab as VS Code does: the new tab opens at its index while the old
 * one is still active, becomes active, and the old one closes last.
 */
function switchInPlace(old: Tab, input: unknown): Tab {
  const tab: Tab = { ...old, input };
  old.group.tabs.splice(old.group.tabs.indexOf(old), 0, tab);
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  old.group.activeTab = tab;
  tabsChanged.fire({ opened: [], changed: [tab], closed: [] });
  old.group.tabs = old.group.tabs.filter((candidate) => candidate !== old);
  tabsChanged.fire({ opened: [], changed: [], closed: [old] });
  return tab;
}

/** Cursor's Preview button on a VSCodian tab. */
function switchToCursorMarkdown(uri = note): Tab {
  return switchInPlace(vscodianTab(uri), undefined);
}

/**
 * VS Code rebuilds its tab model for some editor changes: every tab becomes
 * a new object, without a tab event.
 */
function rebuildTabModel() {
  const active = group.tabs.indexOf(group.activeTab!);
  group.tabs = group.tabs.map((tab) => ({ ...tab }));
  group.activeTab = group.tabs[active];
}

function delayWarm() {
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  beforeOpen = () => pending;
  return release;
}

for (const isDirty of [false, true]) {
  test(`an already-materialized ${isDirty ? "dirty" : "clean"} text tab reclaims without waiting for another document open`, async (t) => {
    const release = delayWarm();
    t.after(release);
    const stop = host.reclaim.registerReclaim();
    t.after(() => stop.dispose());
    const tab = cursorTab();
    tab.input = new TabInputText(Uri.parse(note));
    tab.isDirty = isDirty;
    tab.isPreview = !isDirty;
    documents[0]!.isDirty = isDirty;

    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    assert.deepEqual(warmed, [], "showTextDocument already loaded this note");
    assert.deepEqual(commands, [
      ["vscode.openWith", note, viewType, { viewColumn: 1, preview: !isDirty }],
    ]);
    tabsChanged.fire({ opened: [], changed: [tab], closed: [] });
    await tick();
    assert.equal(
      commands.length,
      1,
      "repeated tab events must not reopen twice",
    );
    assert.equal(group.tabs.includes(tab), isDirty);
    assert.equal(documents[0]?.isDirty, isDirty);
  });
}

test("a note already shown as text when the extension starts is reclaimed once", async (t) => {
  // A restored window, or a note passed on the command line: no tab event
  // follows, so reclaim judges the open tabs when it starts.
  const tab = cursorTab();
  tab.input = new TabInputText(Uri.parse(note));
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  assert.deepEqual(commands, [], "registering alone judges nothing");
  stop.adoptOpenTabs();
  await tick();
  assert.deepEqual(commands, [
    ["vscode.openWith", note, viewType, { viewColumn: 1, preview: false }],
  ]);
  tabsChanged.fire({ opened: [], changed: [tab], closed: [] });
  await tick();
  assert.equal(commands.length, 1, "a later tab event does not reopen it");
});

test("a text tab without a matching materialized document still awaits warming", async (t) => {
  const release = delayWarm();
  t.after(release);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const tab = cursorTab();
  tab.input = new TabInputText(Uri.parse(note));
  documents[0] = { uri: Uri.parse("file:///vault/Other.md"), isDirty: false };

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  assert.deepEqual(warmed, [note]);
  assert.deepEqual(commands, []);
  release();
  await tick();
  assert.equal(commands.length, 1);
});

for (const optOut of [
  "Open as Text",
  "openWith default",
  "handoff lease",
] as const) {
  test(`a materialized text tab keeps its native editor for ${optOut}`, async (t) => {
    const stop = host.reclaim.registerReclaim();
    t.after(() => stop.dispose());
    const tab = cursorTab();
    tab.input = new TabInputText(Uri.parse(note));
    if (optOut === "handoff lease") {
      const lease = host.reclaim.handoffLease.acquire(note);
      t.after(lease.release);
    } else if (optOut === "openWith default") {
      await host.commands
        .createHostCommands()
        .execute("vscode.openWith", note, "default");
      commands.length = 0;
    } else {
      host.reclaim.textBypass.allow(note);
    }

    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    await tick();
    assert.deepEqual(warmed, []);
    assert.deepEqual(commands, []);
    assert.ok(group.tabs.includes(tab));
  });
}

test("a second native text request within the transfer cooldown keeps text", async (t) => {
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const first = cursorTab();
  first.input = new TabInputText(Uri.parse(note));
  tabsChanged.fire({ opened: [first], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);

  const second = cursorTab();
  second.input = new TabInputText(Uri.parse(note));
  tabsChanged.fire({ opened: [second], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
  assert.ok(group.tabs.includes(second));
});

/** A workspace state that outlives one registration, as across a reload. */
function memento() {
  const values = new Map<string, unknown>();
  return {
    values,
    get: <T>(key: string, fallback?: T) =>
      (values.has(key) ? values.get(key) : fallback) as T,
    update: async (key: string, value: unknown) => {
      values.set(key, value);
    },
    keys: () => [...values.keys()],
  };
}

/**
 * In-place workbench→text (Claude showTextDocument, or Reopen With… without
 * a prior bypass). Pass `{ bypass: true }` to simulate Open as Text / Toggle.
 */
function switchToText({ bypass = false } = {}): Tab {
  if (bypass) {
    host.reclaim.textBypass.allow(note);
  }
  documents.push({ uri: Uri.parse(note), isDirty: false });
  return switchInPlace(vscodianTab(), new TabInputText(Uri.parse(note)));
}

test("default: in-place workbench→text without bypass is not reclaimed", async (t) => {
  const state = memento();
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  switchToText();
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
  // Stickiness restore: default-off workbench→text still keeps readerText.
  assert.deepEqual(state.values.get("vscodian.reclaim.readerText"), [note]);
});

test("default: workbench→text without bypass stays text after a window reload", async (t) => {
  const state = memento();
  const first = host.reclaim.registerReclaim(undefined, state as never);
  switchToText();
  await tick();
  assert.deepEqual(state.values.get("vscodian.reclaim.readerText"), [note]);
  first.dispose();

  const second = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => second.dispose());
  second.adoptOpenTabs();
  await tick();
  assert.deepEqual(commands, []);
});

test("default: workbench→text without bypass ends with its last text tab", async (t) => {
  const state = memento();
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  const text = switchToText();
  await tick();
  assert.deepEqual(state.values.get("vscodian.reclaim.readerText"), [note]);
  group.tabs = group.tabs.filter((tab) => tab !== text);
  tabsChanged.fire({ opened: [], changed: [], closed: [text] });
  assert.deepEqual(state.values.get("vscodian.reclaim.readerText"), []);

  // A chat link then opens the note as text in a new tab: back to VSCodian.
  const link = cursorTab();
  link.input = new TabInputText(Uri.parse(note));
  tabsChanged.fire({ opened: [link], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
});

test("opt-in reclaimInPlace: workbench→text without bypass is reclaimed (Claude)", async (t) => {
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const text = switchToText();
  await tick();
  assert.equal(commands.length, 1);
  assert.equal(commands[0]?.[0], "vscode.openWith");
  assert.equal(commands[0]?.[2], viewType);
  // vscodianTab starts dirty; dirty native tabs stay after openWith.
  assert.ok(group.tabs.includes(text));
});

test("opt-in reclaimInPlace: tab rebuild during Search wait still reclaims workbench→text", async (t) => {
  // Host GUI PR #468: workspaceEditor enables the Search selection wait. Cursor
  // rebuilds Tab objects after Reopen With / showTextDocument; the wait must
  // not drop the transfer when the scheduled tab identity is stale.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  switchToText();
  rebuildTabModel();
  t.mock.timers.tick(250);
  await tick();
  assert.equal(commands.length, 1);
  assert.equal(commands[0]?.[0], "vscode.openWith");
  assert.equal(commands[0]?.[2], viewType);
});

test("opt-in reclaimInPlace: selection ready after tab rebuild reclaims without force timer", async (t) => {
  // waiting/pending must be keyed by uri+column: after rebuild, selection-driven
  // ready(liveTab) must hit the in-flight wait — not only the 250ms force path.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  switchToText();
  rebuildTabModel();
  const live = group.activeTab!;
  const editor = nativeHunkEditor(live, 947);
  selectionChanged.fire({ textEditor: editor });
  await tick();
  assert.equal(
    commands.length,
    1,
    "selection ready must open after Tab rebuild without waiting for force",
  );
  assert.equal(commands[0]?.[0], "vscode.openWith");
  assert.equal(commands[0]?.[2], viewType);
});

test("opt-in reclaimInPlace: unbidden workbench skip does not write readerText", async (t) => {
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  settings.set("vscodian.markdown.editor.reclaimTextEditor", "off");
  const state = memento();
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  switchToText();
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
  assert.equal(state.values.has("vscodian.reclaim.readerText"), false);
});

test("opt-in reclaimInPlace: other→text without bypass is reclaimed", async (t) => {
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  // Cursor Markdown tab already shown (input-less); register after so the
  // workbench→other open is not judged.
  const other = cursorTab();
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const text = switchInPlace(other, new TabInputText(Uri.parse(note)));
  await tick();
  assert.equal(commands.length, 1);
  assert.equal(commands[0]?.[0], "vscode.openWith");
  assert.equal(commands[0]?.[2], viewType);
  assert.ok(group.tabs.includes(text));
});

test("opt-in reclaimInPlace: workbench→text with bypass stays (Open as Text)", async (t) => {
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  switchToText({ bypass: true });
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
});

test("an in-place workbench→text open with bypass stays (Open as Text)", async (t) => {
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  switchToText({ bypass: true });
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
});

test("a command selection in a text tab the reader keeps does not move it", async (t) => {
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const text = switchToText({ bypass: true });
  await tick();
  // Find, go to line or an agent's jump, long after any bypass ran out.
  (
    host.reclaim.textBypass as unknown as { until: Map<string, number> }
  ).until.set(note, Date.now() - 1);
  const editor = nativeHunkEditor(text, 947);
  selectionChanged.fire({ textEditor: editor, kind: 3 });
  await tick();
  assert.deepEqual(commands, []);
  assert.ok(group.tabs.includes(text));
});

test("a note kept as text stays text after a window reload", async (t) => {
  const state = memento();
  const first = host.reclaim.registerReclaim(undefined, state as never);
  switchToText({ bypass: true });
  await tick();
  (
    host.reclaim.textBypass as unknown as { until: Map<string, number> }
  ).until.set(note, Date.now() - 1);
  first.dispose();

  const second = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => second.dispose());
  second.adoptOpenTabs();
  await tick();
  assert.deepEqual(commands, []);
});

test("keeping a note as text ends with its last text tab", async (t) => {
  const state = memento();
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  const text = switchToText({ bypass: true });
  await tick();
  // Open as Text only needs the short bypass to establish readerText.keep;
  // expire it so a later tool open is not still treated as opt-out.
  (
    host.reclaim.textBypass as unknown as { until: Map<string, number> }
  ).until.set(note, Date.now() - 1);
  group.tabs = group.tabs.filter((tab) => tab !== text);
  tabsChanged.fire({ opened: [], changed: [], closed: [text] });
  assert.deepEqual(state.values.get("vscodian.reclaim.readerText"), []);

  // A chat link then opens the note as text in a new tab: back to VSCodian.
  const link = cursorTab();
  link.input = new TabInputText(Uri.parse(note));
  tabsChanged.fire({ opened: [link], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
});

test("an input-less dirty Cursor tab awaits warming before the custom-editor handoff", async (t) => {
  const release = delayWarm();
  t.after(release);
  t.after(() => stop.dispose());
  const stop = host.reclaim.registerReclaim();
  const tab = switchToCursorMarkdown();
  assert.deepEqual(warmed, [note]);
  assert.deepEqual(commands, []);
  release();
  await tick();
  assert.deepEqual(commands, [
    ["vscode.openWith", note, viewType, { viewColumn: 1, preview: false }],
  ]);
  assert.ok(group.tabs.includes(tab));
  assert.equal(documents[0]?.isDirty, true);
  assert.ok(
    scopes.some(
      (scope) => scope.section === "vscodian.markdown" && scope.uri === note,
    ),
  );
});

test("a primary Cursor Markdown tab whose label names a note is reclaimed", async (t) => {
  // cursorTab opens a matching textDocument so labelUri resolves. Plan editors
  // without that document never classify (no URI) and stay alone.
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  tabsChanged.fire({ opened: [cursorTab()], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
  assert.equal(commands[0]?.[0], "vscode.openWith");
  assert.equal(commands[0]?.[2], viewType);
});

for (const unidentified of [
  "file:///vault/Feature.plan.md",
  "file:///vault/.cursor/plans/Feature.md",
  "file:///vault/.claude/commands/Feature.md",
]) {
  test(`an input-less tab labelled like the note ${unidentified} is not identified as Cursor Markdown and stays`, async (t) => {
    // Cursor's plan editor is input-less and named by basename too; its tab
    // must survive even though a matching textDocument makes labelUri resolve.
    const stop = host.reclaim.registerReclaim();
    t.after(() => stop.dispose());
    const tab = cursorTab(unidentified);
    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    await tick();
    assert.deepEqual(warmed, []);
    assert.deepEqual(commands, []);
    assert.deepEqual(group.tabs, [tab], "the tab is not closed");
  });
}

test("an input-less tab with no matching note document is left alone", async (t) => {
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const tab: Tab = {
    input: undefined,
    label: "Plan",
    isDirty: false,
    isPreview: false,
    group,
  };
  group.tabs.push(tab);
  group.activeTab = tab;
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
});

test("Cursor's Preview switch on a VSCodian tab comes back as a single VSCodian tab", async (t) => {
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  documents.push({ uri: Uri.parse(note), isDirty: false });
  const vscodian = vscodianTab();
  vscodian.isDirty = false;
  let reopened: Tab | undefined;
  afterCommand = () => {
    // openWith opens the VSCodian tab beside the Cursor Markdown tab, and
    // Cursor then rebuilds its tab model.
    reopened = { ...vscodian };
    group.tabs.push(reopened);
    group.activeTab = reopened;
    tabsChanged.fire({ opened: [reopened], changed: [], closed: [] });
    rebuildTabModel();
    reopened = group.activeTab;
  };
  switchInPlace(vscodian, undefined);
  await tick();
  assert.deepEqual(warmed, [note]);
  assert.equal(commands.length, 1);
  assert.deepEqual(group.tabs, [reopened], "the clean Cursor tab closes");
});

test("a tab model rebuilt while warming still transfers the shown native tab", async (t) => {
  const release = delayWarm();
  t.after(release);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  switchToCursorMarkdown();
  rebuildTabModel();
  release();
  await tick();
  assert.equal(commands.length, 1);
});

test("closing a VSCodian tab beside a Cursor Markdown tab of the same note does not reopen it", async (t) => {
  const markdown = cursorTab();
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  for (let attempt = 0; attempt < 3; attempt++) {
    const vscodian = vscodianTab();
    tabsChanged.fire({ opened: [vscodian], changed: [], closed: [] });
    // Closing the active tab activates its neighbour first.
    group.activeTab = markdown;
    tabsChanged.fire({ opened: [], changed: [markdown], closed: [] });
    group.tabs = group.tabs.filter((tab) => tab !== vscodian);
    tabsChanged.fire({ opened: [], changed: [], closed: [vscodian] });
    await tick();
  }
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
});

for (const transfer of ["completed", "closed", "another preview"] as const) {
  test(`a tab ${transfer} during warming does not reopen`, async (t) => {
    const release = delayWarm();
    t.after(release);
    const stop = host.reclaim.registerReclaim();
    t.after(() => stop.dispose());
    const tab = switchToCursorMarkdown();
    if (transfer === "completed") {
      tab.input = new TabInputCustom(Uri.parse(note), viewType);
    } else if (transfer === "another preview") {
      tab.input = new TabInputCustom(Uri.parse(note), "another.preview");
    } else {
      group.tabs = [];
    }
    release();
    await tick();
    assert.deepEqual(warmed, [note]);
    assert.deepEqual(commands, []);
  });
}

test("selecting another tab during warming does not steal focus back", async (t) => {
  const release = delayWarm();
  t.after(release);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const other = cursorTab(`file:///vault/Other-${serial}.md`);
  switchToCursorMarkdown();
  assert.deepEqual(warmed, [note]);
  group.activeTab = other;
  release();
  await tick();
  assert.deepEqual(commands, [], "openWith must not override the newer tab");
});

test("selecting another same-URI editor during warming does not reopen", async (t) => {
  const release = delayWarm();
  t.after(release);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const tab = switchToCursorMarkdown();
  const sibling: Tab = {
    input: new TabInputCustom(Uri.parse(note), viewType),
    label: tab.label,
    isDirty: false,
    isPreview: false,
    group,
  };
  group.tabs.push(sibling);
  assert.deepEqual(warmed, [note]);
  group.activeTab = sibling;
  release();
  await tick();
  assert.deepEqual(commands, [], "same-URI custom tab must keep focus");
});

test("same-URI VSCodian tab events keep the lease until the last text tab closes", async (t) => {
  const workbench = cursorTab();
  workbench.input = new TabInputCustom(Uri.parse(note), viewType);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const lease = host.reclaim.handoffLease.acquire(note);
  lease.promote();
  t.after(lease.release);
  const text = cursorTab();
  text.input = new TabInputText(Uri.parse(note));

  // The VSCodian tab becomes inactive as the handed-off text tab opens.
  tabsChanged.fire({ opened: [text], changed: [workbench], closed: [] });
  assert.equal(host.reclaim.handoffLease.has(note), true);

  const sibling = cursorTab();
  sibling.input = new TabInputCustom(Uri.parse(note), viewType);
  group.activeTab = text;
  tabsChanged.fire({ opened: [sibling], changed: [], closed: [] });
  assert.equal(host.reclaim.handoffLease.has(note), true);

  group.tabs = group.tabs.filter((tab) => tab !== workbench);
  tabsChanged.fire({ opened: [], changed: [], closed: [workbench] });
  assert.equal(host.reclaim.handoffLease.has(note), true);
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, [], "reclaim must not interrupt Cursor Edit");

  group.tabs = group.tabs.filter((tab) => tab !== text);
  group.activeTab = sibling;
  tabsChanged.fire({ opened: [], changed: [sibling], closed: [text] });
  assert.equal(host.reclaim.handoffLease.has(note), false);

  switchInPlace(sibling, undefined);
  await tick();
  assert.equal(commands[0]?.[0], "vscode.openWith");
});

test("closing one of two native text tabs keeps the handoff lease", (t) => {
  const first = cursorTab();
  first.input = new TabInputText(Uri.parse(note));
  const last = cursorTab();
  last.input = new TabInputText(Uri.parse(note));
  const otherGroup = { viewColumn: 2, tabs: [last], activeTab: last };
  last.group = otherGroup;
  group.tabs = [first];
  vscode.window.tabGroups.all.push(otherGroup);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const lease = host.reclaim.handoffLease.acquire(note);
  lease.promote();
  t.after(lease.release);

  group.tabs = [];
  tabsChanged.fire({ opened: [], changed: [], closed: [first] });
  assert.equal(host.reclaim.handoffLease.has(note), true);

  otherGroup.tabs = [];
  tabsChanged.fire({ opened: [], changed: [], closed: [last] });
  assert.equal(host.reclaim.handoffLease.has(note), false);
});

test("switching the last native text tab to Cursor Markdown ends the handoff and comes back", async (t) => {
  const tab = cursorTab();
  tab.input = new TabInputText(Uri.parse(note));
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const lease = host.reclaim.handoffLease.acquire(note);
  lease.promote();
  t.after(lease.release);

  // The Cursor Markdown tab is shown while the text tab still holds the lease.
  switchInPlace(tab, undefined);
  await tick();
  assert.equal(host.reclaim.handoffLease.has(note), false);
  assert.equal(commands[0]?.[0], "vscode.openWith");
});

test("a Cursor Markdown tab the handoff held stays when the session ends elsewhere", async (t) => {
  const text = cursorTab();
  text.input = new TabInputText(Uri.parse(note));
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const lease = host.reclaim.handoffLease.acquire(note);
  lease.promote();
  t.after(lease.release);
  const beside = cursorTab();
  beside.input = new TabInputText(Uri.parse(note));
  const markdown = switchInPlace(beside, undefined);

  // The session ends with the other text tab, while another note is shown.
  cursorTab(`file:///vault/Other-${serial}.md`);
  group.tabs = group.tabs.filter((tab) => tab !== text);
  tabsChanged.fire({ opened: [], changed: [], closed: [text] });
  assert.equal(host.reclaim.handoffLease.has(note), false);
  group.activeTab = markdown;
  tabsChanged.fire({ opened: [], changed: [markdown], closed: [] });
  await tick();
  assert.deepEqual(commands, []);
});

test("a lease acquired during queued reclaim survives sibling tab changes", async (t) => {
  const release = delayWarm();
  t.after(release);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const text = switchToCursorMarkdown();
  assert.deepEqual(warmed, [note]);

  text.input = new TabInputText(Uri.parse(note));
  const lease = host.reclaim.handoffLease.acquire(note);
  t.after(lease.release);
  const sibling = cursorTab();
  sibling.input = new TabInputCustom(Uri.parse(note), viewType);
  group.activeTab = text;
  tabsChanged.fire({ opened: [sibling], changed: [], closed: [] });
  group.tabs = [text];
  tabsChanged.fire({ opened: [], changed: [], closed: [sibling] });
  release();
  await tick();
  assert.equal(host.reclaim.handoffLease.has(note), true);
  assert.deepEqual(commands, [], "queued openWith must honor the lease");
});

test("pending handoff survives the last text tab closing and suppresses queued reclaim", async (t) => {
  const document: TextEditor["document"] = {
    uri: Uri.parse(note),
    isDirty: true,
    version: 1,
    getText: () => "abcdef",
    positionAt: (offset) => new Position(0, offset),
  };
  documents.push(document);
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  t.after(() => host.reclaim.handoffLease.clear(note));
  const resume = delayWarm();
  t.after(resume);
  // Reclaim was queued before Edit A established its native session.
  const firstText = switchToCursorMarkdown();
  assert.deepEqual(warmed, [note]);
  firstText.input = new TabInputText(Uri.parse(note));
  host.reclaim.handoffLease.acquire(note).promote();

  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const pending = handOffSelection(surface, note, {
    from: 2,
    to: 4,
    text: "cd",
    version: 1,
  });
  assert.deepEqual(warmed, [note, note], "Edit B is paused in warm");
  group.tabs = [];
  group.activeTab = undefined;
  tabsChanged.fire({ opened: [], changed: [], closed: [firstText] });
  assert.equal(host.reclaim.handoffLease.has(note), true);

  // The native tab reappears before either warm operation has resumed.
  const nextText = cursorTab();
  nextText.input = new TabInputText(Uri.parse(note));
  tabsChanged.fire({ opened: [nextText], changed: [], closed: [] });
  assert.deepEqual(
    warmed,
    [note, note],
    "B's pending token blocks new reclaim",
  );
  resume();
  const result = await pending;
  assert.equal(result.ok, true);
  await tick();
  assert.equal(host.reclaim.handoffLease.has(note), true);
  assert.deepEqual(commands, [], "queued openWith must not interrupt Edit B");

  group.tabs = [];
  group.activeTab = undefined;
  tabsChanged.fire({ opened: [], changed: [], closed: [nextText] });
  assert.equal(host.reclaim.handoffLease.has(note), false, "B was promoted");
});

test("failed second same-URI surface handoff keeps the first lease", async (t) => {
  const document: TextEditor["document"] = {
    uri: Uri.parse(note),
    isDirty: true,
    version: 1,
    getText: () => "abcdef",
    positionAt: (offset) => new Position(0, offset),
  };
  documents.push(document);
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  t.after(() => host.reclaim.handoffLease.clear(note));
  const selection = { from: 2, to: 4, text: "cd", version: 1 };
  const first = await handOffSelection(surface, note, selection);
  assert.equal(first.ok, true);
  assert.equal(host.reclaim.handoffLease.has(note), true);

  document.version = 2;
  const second = await handOffSelection(surface, note, selection);
  assert.deepEqual(second, { ok: false, reason: "changed" });
  assert.equal(
    host.reclaim.handoffLease.has(note),
    true,
    "first native Edit lease must survive a failed retry",
  );
});

test("Cursor handoff surface forces language markdown on open and show", async () => {
  const host = loadHost();
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const opened = await surface.open(note);
  const native = documents.find((d) => d.uri.toString() === note);
  assert.equal(native?.languageId, "markdown");
  assert.equal(opened.uri, note);
  const editor = await surface.show(
    opened,
    mirrorRange,
    surface.claimMirror(note),
  );
  assert.equal(editor.document.uri, note);
  assert.equal(
    documents.find((d) => d.uri.toString() === note)?.languageId,
    "markdown",
  );
});

test("dismiss reopens VSCodian when only the mirror tab remains", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, { claim });
  assert.equal(
    group.tabs.some((tab) => tab.input instanceof TabInputText),
    false,
  );
  assert.deepEqual(commands, [
    [
      "vscode.openWith",
      note,
      viewType,
      {
        viewColumn: 1,
        preview: false,
        preserveFocus: false,
        background: false,
      },
    ],
  ]);
});

test("dismiss puts Live Preview back behind the tab the reader moved on to", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const other = cursorTab("file:///vault/Other.md");
  other.input = new TabInputText(Uri.parse("file:///vault/Other.md"));
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, { claim });
  assert.deepEqual(group.tabs, [other]);
  assert.deepEqual(commands, [
    [
      "vscode.openWith",
      note,
      viewType,
      { viewColumn: 1, preview: false, preserveFocus: true, background: true },
    ],
  ]);
});

test("dismiss leaves a note closed when the reader closed its mirror", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const mirror = group.tabs.find(isTextTab)!;
  group.tabs = [];
  tabsChanged.fire({ opened: [], changed: [], closed: [mirror] });
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, { claim });
  assert.deepEqual(commands, [], "Close All must not bring the note back");
});

test("dismiss with restore:false closes a remaining mirror without reopening", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const other = cursorTab("file:///vault/Other.md");
  other.input = new TabInputText(Uri.parse("file:///vault/Other.md"));
  group.activeTab = other;
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, { restore: false, claim });
  assert.deepEqual(group.tabs, [other]);
  assert.deepEqual(commands, [], "reader-closed dismiss must not openWith");
});

test("dismiss with promptId closes Cursor's prompt bar before the mirror", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  vscode.window.activeTextEditor = {
    viewColumn: 1,
    document: {
      uri: Uri.parse(note),
      isDirty: false,
      version: 1,
      getText: () => "",
      positionAt: (offset) => new Position(0, offset),
    },
    selection: new Range(new Position(0, 0), new Position(0, 0)),
  };
  await surface.dismiss(note, {
    restore: true,
    promptId: "prompt-abc",
    claim,
  });
  assert.deepEqual(commands[0], [
    "aipopup.action.closePromptBar",
    "prompt-abc",
  ]);
  assert.equal(
    group.tabs.some((tab) => tab.input instanceof TabInputText),
    false,
  );
  assert.equal(
    commands.some((entry) => entry[0] === "vscode.openWith"),
    true,
  );
});

test("dismiss with promptId preserves reader focus after closing the prompt", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const other = cursorTab("file:///vault/Other.md");
  other.input = new TabInputCustom(
    Uri.parse("file:///vault/Other.md"),
    viewType,
  );
  group.activeTab = other;
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, {
    restore: true,
    promptId: "prompt-bg",
    claim,
  });
  assert.deepEqual(commands[0], ["aipopup.action.closePromptBar", "prompt-bg"]);
  assert.deepEqual(commands.at(-1), [
    "vscode.openWith",
    note,
    viewType,
    { viewColumn: 1, preview: false, preserveFocus: true, background: true },
  ]);
});

test("dismiss with restore:false stashes promptId when the mirror is already gone", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, { restore: false, promptId: "prompt-stale" });
  assert.deepEqual(
    commands,
    [],
    "must not flash the note open to close the bar",
  );
  await surface.clearStaleEditPrompt?.(note);
  assert.deepEqual(commands, [
    ["aipopup.action.closePromptBar", "prompt-stale"],
  ]);
});

test("dismiss closes the mirror tab by identity while another tab is active", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const other = cursorTab("file:///vault/Other.md");
  other.input = new TabInputCustom(
    Uri.parse("file:///vault/Other.md"),
    viewType,
  );
  group.activeTab = other;
  // Stale activeTextEditor still names the mirror — must not closeActiveEditor.
  vscode.window.activeTextEditor = {
    document: {
      uri: Uri.parse(note),
      isDirty: false,
      version: 1,
      getText: () => "",
      positionAt: (offset) => new Position(0, offset),
    },
    selection: new Range(new Position(0, 0), new Position(0, 0)),
  };
  await surface.dismiss(note, { claim });
  assert.deepEqual(group.tabs, [other], "only the mirror tab closes");
  assert.deepEqual(commands, [
    [
      "vscode.openWith",
      note,
      viewType,
      { viewColumn: 1, preview: false, preserveFocus: true, background: true },
    ],
  ]);
});

test("dismiss does not reopen VSCodian when a Live Preview sibling remains", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  vscodianTab();
  const claim = await openMirror(surface);
  vscode.window.activeTextEditor = undefined;
  await surface.dismiss(note, { claim });
  assert.equal(
    group.tabs.some((tab) => tab.input instanceof TabInputCustom),
    true,
  );
  assert.deepEqual(commands, []);
});

test("dismiss→VSCodian preserves selection and exact top visible line", async () => {
  const { nativeOpeningSelection } =
    await import("../../../src/host/native-selection-open");
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i}`);
  const body = lines.join("\n");
  const topLine = 12;
  const selStart = new Position(18, 0);
  const selEnd = new Position(18, 4);
  const offsetAt = (position: Position) =>
    lines
      .slice(0, position.line)
      .reduce((length, value) => length + value.length + 1, 0) +
    position.character;
  vscode.window.activeTextEditor = {
    document: {
      uri: Uri.parse(note),
      isDirty: false,
      version: 1,
      getText: () => body,
      positionAt: (offset) => new Position(0, offset),
      offsetAt,
    },
    selection: new Range(selStart, selEnd),
    visibleRanges: [new Range(new Position(topLine, 0), new Position(30, 0))],
  };

  let during: { anchor: number; head: number; topLine?: number } | undefined;
  afterCommand = () => {
    during = nativeOpeningSelection(note, 1);
  };

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(
    during,
    {
      anchor: offsetAt(selStart),
      head: offsetAt(selEnd),
      topLine,
    },
    "top visible line identity must match exactly, not nearby",
  );
  assert.equal(
    commands.some((entry) => entry[0] === "vscode.openWith"),
    true,
  );
});

test("dismiss captures mirror range when Chat stole focus but mirror tab remains", async () => {
  const { nativeOpeningSelection } =
    await import("../../../src/host/native-selection-open");
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i}`);
  const body = lines.join("\n");
  const topLine = 12;
  const selStart = new Position(18, 0);
  const selEnd = new Position(18, 4);
  const offsetAt = (position: Position) =>
    lines
      .slice(0, position.line)
      .reduce((length, value) => length + value.length + 1, 0) +
    position.character;
  const mirrorEditor: TextEditor = {
    document: {
      uri: Uri.parse(note),
      isDirty: false,
      version: 1,
      getText: () => body,
      positionAt: (offset) => new Position(0, offset),
      offsetAt,
    },
    selection: new Range(selStart, selEnd),
    visibleRanges: [new Range(new Position(topLine, 0), new Position(30, 0))],
  };
  // Chat stole focus: active editor is gone, but the mirror stays visible.
  vscode.window.activeTextEditor = undefined;
  vscode.window.visibleTextEditors = [mirrorEditor];

  let during: { anchor: number; head: number; topLine?: number } | undefined;
  afterCommand = () => {
    during = nativeOpeningSelection(note, 1);
  };

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(
    during,
    {
      anchor: offsetAt(selStart),
      head: offsetAt(selEnd),
      topLine,
    },
    "restore pin must survive Chat focus steal via visible mirror editor",
  );
  assert.equal(
    commands.some((entry) => entry[0] === "vscode.openWith"),
    true,
  );
});

test("dismiss restores the mirror's own selection when the note is also open natively in another column", async () => {
  const { nativeOpeningSelection } =
    await import("../../../src/host/native-selection-open");
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const native = cursorTab();
  native.input = new TabInputText(Uri.parse(note));
  native.isDirty = false;
  // The reader has the note open natively in column 2; the handoff's mirror
  // opens in the active column 1.
  const beside = { viewColumn: 2, tabs: [native], activeTab: native };
  native.group = beside;
  group.tabs = [];
  group.activeTab = undefined;
  vscode.window.tabGroups.all.push(beside);
  const claim = await openMirror(surface);
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i}`);
  const body = lines.join("\n");
  const offsetAt = (position: Position) =>
    lines
      .slice(0, position.line)
      .reduce((length, value) => length + value.length + 1, 0) +
    position.character;
  const editorAt = (
    viewColumn: number,
    selection: Range,
    topLine: number,
  ): TextEditor => ({
    viewColumn,
    document: {
      uri: Uri.parse(note),
      isDirty: false,
      version: 1,
      getText: () => body,
      positionAt: (offset) => new Position(0, offset),
      offsetAt,
    },
    selection,
    visibleRanges: [new Range(new Position(topLine, 0), new Position(30, 0))],
  });
  const mirrorSelection = new Range(new Position(18, 0), new Position(18, 4));
  const mirrorEditor = editorAt(1, mirrorSelection, 12);
  const nativeEditor = editorAt(
    2,
    new Range(new Position(3, 1), new Position(3, 2)),
    1,
  );
  // The native editor is first in visibleTextEditors and is the active one.
  vscode.window.activeTextEditor = nativeEditor;
  vscode.window.visibleTextEditors = [nativeEditor, mirrorEditor];

  let during: { anchor: number; head: number; topLine?: number } | undefined;
  afterCommand = () => {
    during = nativeOpeningSelection(note, 1);
  };

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(
    during,
    {
      anchor: offsetAt(mirrorSelection.start),
      head: offsetAt(mirrorSelection.end),
      topLine: 12,
    },
    "the editor in the closed mirror's column, not the first visible one",
  );
  assert.deepEqual(group.tabs, [], "only the mirror tab was closed");
  assert.deepEqual(beside.tabs, [native]);
});

/** A text tab of the note that appears in `column`, as Cursor's own Edit opens it. */
function openTextTab(column: typeof group) {
  const tab: Tab = {
    input: new TabInputText(Uri.parse(note)),
    label: Uri.parse(note).path.split("/").at(-1)!,
    isDirty: false,
    isPreview: false,
    group: column,
  };
  column.tabs.push(tab);
  column.activeTab = tab;
  return tab;
}

/** A group beside the first, as a second editor column. */
function addColumn(viewColumn: number, tabs: Tab[] = []) {
  const column = {
    viewColumn,
    tabs,
    activeTab: tabs.at(-1) as Tab | undefined,
  };
  for (const tab of tabs) {
    tab.group = column;
  }
  vscode.window.tabGroups.all.push(column);
  return column;
}

/** The reader's own Open as Text tab of the note, with unsaved edits. */
function readerTextTab() {
  const tab = cursorTab();
  tab.input = new TabInputText(Uri.parse(note));
  tab.isDirty = true;
  return tab;
}

const noteEditorAt = (viewColumn: number): TextEditor => ({
  viewColumn,
  document: {
    uri: Uri.parse(note),
    isDirty: true,
    version: 1,
    getText: () => "abcdef",
    positionAt: (offset) => new Position(0, offset),
    offsetAt: (position) => position.character,
  },
  selection: new Range(new Position(0, 0), new Position(0, 1)),
  visibleRanges: [new Range(new Position(0, 0), new Position(5, 0))],
});

test("dismiss closes only the later-column mirror and leaves a dirty earlier-column text tab", async () => {
  const { nativeOpeningSelection } =
    await import("../../../src/host/native-selection-open");
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  const claim = await openMirror(surface);
  assert.equal(
    vscode.window.activeTextEditor?.viewColumn,
    2,
    "show() opens the mirror in the active column",
  );
  const mirror = beside.tabs.find(isTextTab)!;
  assert.notEqual(mirror, reader);
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i}`);
  const offsetAt = (position: Position) =>
    lines
      .slice(0, position.line)
      .reduce((length, value) => length + value.length + 1, 0) +
    position.character;
  const editorAt = (
    viewColumn: number,
    selection: Range,
    topLine: number,
  ): TextEditor => ({
    ...noteEditorAt(viewColumn),
    document: {
      ...noteEditorAt(viewColumn).document,
      getText: () => lines.join("\n"),
      offsetAt,
    },
    selection,
    visibleRanges: [new Range(new Position(topLine, 0), new Position(30, 0))],
  });
  const mirrorSelection = new Range(new Position(18, 0), new Position(18, 4));
  const mirrorEditor = editorAt(2, mirrorSelection, 12);
  const readerEditor = editorAt(
    1,
    new Range(new Position(3, 1), new Position(3, 2)),
    1,
  );
  // The reader is looking at their Open as Text tab in column 1 when dismiss
  // runs; the mirror is still the active tab of its own group.
  vscode.window.tabGroups.activeTabGroup = group;
  vscode.window.activeTextEditor = readerEditor;
  vscode.window.visibleTextEditors = [readerEditor, mirrorEditor];

  let during: { anchor: number; head: number; topLine?: number } | undefined;
  afterCommand = () => {
    during = nativeOpeningSelection(note, 2);
  };

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(
    during,
    {
      anchor: offsetAt(mirrorSelection.start),
      head: offsetAt(mirrorSelection.end),
      topLine: 12,
    },
    "restore the mirror's selection in its own column, not the earlier tab's",
  );
  assert.deepEqual(group.tabs, [reader], "the dirty Open as Text tab remains");
  assert.equal(reader.isDirty, true);
  assert.deepEqual(beside.tabs, [], "only the later-column mirror was closed");
  assert.deepEqual(commands.at(-1), [
    "vscode.openWith",
    note,
    viewType,
    { viewColumn: 2, preview: false, preserveFocus: true, background: false },
  ]);
});

test("dismiss with promptId still leaves a dirty earlier-column text tab", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  const claim = await openMirror(surface);
  vscode.window.tabGroups.activeTabGroup = group;
  vscode.window.activeTextEditor = noteEditorAt(1);

  await surface.dismiss(note, {
    restore: true,
    promptId: "prompt-col",
    claim,
  });

  assert.deepEqual(commands[0], [
    "aipopup.action.closePromptBar",
    "prompt-col",
  ]);
  assert.deepEqual(group.tabs, [reader], "dirty earlier-column tab must stay");
  assert.equal(reader.isDirty, true);
  assert.deepEqual(beside.tabs, [], "only the handoff mirror was closed");
  assert.deepEqual(
    commands.find((entry) => entry[0] === "vscode.openWith"),
    [
      "vscode.openWith",
      note,
      viewType,
      { viewColumn: 2, preview: false, preserveFocus: true, background: false },
    ],
  );
});

for (const destination of ["same note", "different note"] as const) {
  test(`leaving Edit for a ${destination} in another column never refocuses the mirror`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
    const surface = host.cursorHandoff.createCursorHandoffSurface();
    const preview = vscodianTab();
    group.tabs = [];
    const beside = addColumn(2, [preview]);
    const reader = readerTextTab();
    if (destination === "different note") {
      reader.input = new TabInputText(Uri.parse("file:///vault/Other.md"));
    }
    vscode.window.tabGroups.activeTabGroup = beside;
    const claim = await openMirror(surface);
    let cleanup: Promise<void> | undefined;
    const watcher = surface.watchEditEnd(
      note,
      (end) => {
        cleanup = surface.dismiss(note, {
          ...end,
          promptId: "prompt-leave",
          claim,
        });
      },
      fakePromptProbe(),
      claim,
    );
    t.after(() => watcher.dispose());
    t.mock.timers.tick(500);
    const show = t.mock.method(vscode.window, "showTextDocument");
    const readerEditor = noteEditorAt(1);
    readerEditor.document.uri = (reader.input as TabInputText).uri;
    vscode.window.tabGroups.activeTabGroup = group;
    vscode.window.activeTextEditor = readerEditor;
    activeEditorChanged.fire(readerEditor);
    t.mock.timers.tick(50);
    assert.ok(cleanup, "leaving the mirror triggers dismissal");
    await cleanup;

    assert.equal(show.mock.callCount(), 0, "no focus change even temporarily");
    assert.equal(vscode.window.tabGroups.activeTabGroup, group);
    assert.equal(vscode.window.activeTextEditor, readerEditor);
    assert.deepEqual(group.tabs, [reader]);
    assert.deepEqual(beside.tabs, [preview]);
    if (destination === "different note") {
      assert.deepEqual(commands, [], "the prompt is deferred");
      await surface.clearStaleEditPrompt?.(note);
    }
    assert.deepEqual(commands, [
      ["aipopup.action.closePromptBar", "prompt-leave"],
    ]);
  });
}

test("restoring Live Preview preserves a column switch during prompt cleanup", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  const claim = await openMirror(surface);
  afterCommand = () => {
    vscode.window.tabGroups.activeTabGroup = group;
    vscode.window.activeTextEditor = noteEditorAt(1);
  };
  await surface.dismiss(note, { promptId: "prompt-switch", claim });
  assert.deepEqual(group.tabs, [reader]);
  assert.deepEqual(commands.at(-1), [
    "vscode.openWith",
    note,
    viewType,
    {
      viewColumn: 2,
      preview: false,
      preserveFocus: true,
      background: false,
    },
  ]);
});

test("dismiss closes nothing when show() revealed the reader's tab in another column", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  revealIfOpen = true;
  const claim = await openMirror(surface);
  assert.equal(
    vscode.window.activeTextEditor?.viewColumn,
    1,
    "workbench.editor.revealIfOpen reveals the reader's tab, even in Active",
  );

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(group.tabs, [reader], "the revealed tab is the reader's");
  assert.deepEqual(beside.tabs, []);
  assert.deepEqual(commands, [], "no mirror closed, so nothing to restore");
});

test("dismiss closes nothing when the group already had the reader's text tab", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  vscodianTab();
  const reader = readerTextTab();
  const claim = await openMirror(surface);
  assert.deepEqual(group.tabs.filter(isTextTab), [reader], "show() reused it");

  await surface.dismiss(note, { restore: true, claim });

  assert.equal(group.tabs.includes(reader), true);
  assert.deepEqual(commands, []);
});

test("dismiss without a claim closes no text tab", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  await surface.dismiss(note, { restore: true });
  assert.deepEqual(group.tabs, [reader]);
  assert.deepEqual(commands, []);
});

test("dismiss follows the mirror when the reader closes an earlier column", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  cursorTab("file:///vault/Other.md").input = new TabInputText(
    Uri.parse("file:///vault/Other.md"),
  );
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  const claim = await openMirror(surface);
  const reader = readerTextTab();
  const third = addColumn(3, [reader]);
  third.tabs = [reader];
  group.tabs = group.tabs.filter((tab) => tab !== reader);
  // Closing column 1 renumbers the rest: the mirror's column becomes 1 and
  // the reader's tab takes the column the mirror used to have.
  vscode.window.tabGroups.all = [beside, third];
  beside.viewColumn = 1;
  third.viewColumn = 2;

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(third.tabs, [reader], "the reader's tab is not the mirror");
  assert.equal(reader.isDirty, true);
  assert.deepEqual(beside.tabs, []);
  assert.deepEqual(
    (commands.at(-1)?.[3] as { viewColumn: number }).viewColumn,
    1,
    "Live Preview returns to the mirror's column as it is now",
  );
});

test("dismiss leaves a mirror the reader dragged to another group", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  const claim = await openMirror(surface);
  // VS Code reports a move between groups as a different Tab.
  const dragged = { ...beside.tabs[0]!, group };
  beside.tabs = [];
  group.tabs = [dragged];

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(group.tabs, [dragged], "an unknown tab is never closed");
  assert.deepEqual(commands, []);
});

test("two handoffs on one note each close only the tab they opened", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const first = await openMirror(surface);
  const mirror = group.tabs.find(isTextTab)!;
  const second = await openMirror(surface);
  assert.deepEqual(group.tabs.filter(isTextTab), [mirror], "show() reused it");

  await surface.dismiss(note, { restore: false, claim: second });
  assert.deepEqual(group.tabs, [mirror], "the second handoff opened no tab");

  await surface.dismiss(note, { restore: false, claim: first });
  assert.deepEqual(group.tabs, []);
});

test("an Edit that replaces another inherits the tab the first one opened", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const first = await openMirror(surface);
  const second = surface.claimMirror(note, first);
  first.release();

  await surface.dismiss(note, { restore: false, claim: second });

  assert.deepEqual(group.tabs, []);
});

test("the claim sees a tab Cursor opens itself, in any column", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  const claim = surface.claimMirror(note);
  await claim.track(async () => {
    tabsChanged.fire({
      opened: [openTextTab(beside)],
      changed: [],
      closed: [],
    });
  });

  await surface.dismiss(note, { restore: false, claim });

  assert.deepEqual(group.tabs, [reader]);
  assert.deepEqual(beside.tabs, []);
});

test("dismiss leaves a reader's split opened immediately after the mirror", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const beside = addColumn(2);
  const split = openTextTab(beside);
  tabsChanged.fire({ opened: [split], changed: [], closed: [] });

  await surface.dismiss(note, { restore: false, claim });
  assert.deepEqual(group.tabs, [], "the handoff's own mirror closes");
  assert.deepEqual(beside.tabs, [split]);
});

test("a step with two new same-note tabs claims neither, even in separate events", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = surface.claimMirror(note);
  const beside = addColumn(2);
  const [first, second] = await claim.track(async () =>
    [group, beside].map((column) => {
      const tab = openTextTab(column);
      tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
      return tab;
    }),
  );
  await surface.dismiss(note, { restore: false, claim });
  assert.deepEqual(group.tabs, [first]);
  assert.deepEqual(beside.tabs, [second]);
});

test("show revealing a reader tab does not claim a split in another column during show", async (t) => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  const show = vscode.window.showTextDocument;
  t.mock.method(
    vscode.window,
    "showTextDocument",
    async (...args: Parameters<typeof show>) => {
      const editor = await show(...args);
      tabsChanged.fire({
        opened: [openTextTab(beside)],
        changed: [],
        closed: [],
      });
      return editor;
    },
  );
  const claim = await openMirror(surface);
  const split = beside.activeTab!;
  await surface.dismiss(note, { restore: false, claim });
  assert.deepEqual(group.tabs, [reader]);
  assert.deepEqual(beside.tabs, [split]);
});

test("a tab first seen after a step that opened nothing is never closed", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = surface.claimMirror(note);
  await claim.track(async () => undefined);
  const late = openTextTab(group);
  tabsChanged.fire({ opened: [late], changed: [], closed: [] });
  await surface.dismiss(note, { restore: false, claim });
  assert.deepEqual(group.tabs, [late]);
});

test("the claim gets a tab whose event arrives just after the step, but not one opened later", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  const third = addColumn(3);
  const claim = surface.claimMirror(note);
  const mirror = await claim.track(async () => openTextTab(beside));
  tabsChanged.fire({ opened: [mirror], changed: [], closed: [] });
  t.mock.timers.tick(500);
  assert.equal(tabsChanged.listeners.size, 0, "the claim stopped watching");
  const later = openTextTab(third);
  tabsChanged.fire({ opened: [later], changed: [], closed: [] });

  await surface.dismiss(note, { restore: false, claim });

  assert.deepEqual(beside.tabs, [], "the late tab was the handoff's");
  assert.deepEqual(third.tabs, [later], "a tab opened after the window is not");
  assert.deepEqual(group.tabs, [reader]);
});

test("one claim spans Cursor's own Edit and the handoff after it", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  const claim = surface.claimMirror(note);
  // A. Cursor opens a tab, then reports no prompt bar.
  await claim.track(async () => {
    tabsChanged.fire({
      opened: [openTextTab(beside)],
      changed: [],
      closed: [],
    });
  });
  // B. The handoff then shows the note in the active column 1.
  vscode.window.tabGroups.activeTabGroup = group;
  group.tabs = [];
  group.activeTab = undefined;
  await surface.show(await surface.open(note), mirrorRange, claim);

  await surface.dismiss(note, { restore: false, claim });

  assert.deepEqual(beside.tabs, [], "the orphan A left is closed too");
  assert.deepEqual(group.tabs, [], "and so is the tab B opened");
  assert.equal(reader.isDirty, true);
});

test("dismiss with a promptId opens no tab when the mirror is gone", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const reader = readerTextTab();
  const beside = addColumn(2);
  vscode.window.tabGroups.activeTabGroup = beside;
  const claim = await openMirror(surface);
  beside.tabs = [];
  vscode.window.tabGroups.activeTabGroup = group;
  vscode.window.activeTextEditor = undefined;

  await surface.dismiss(note, {
    restore: true,
    promptId: "prompt-gone",
    claim,
  });

  assert.deepEqual(commands, [], "no tab is shown to close the bar");
  assert.deepEqual(group.tabs, [reader]);
  assert.deepEqual(beside.tabs, []);
  await surface.clearStaleEditPrompt?.(note);
  assert.deepEqual(commands, [
    ["aipopup.action.closePromptBar", "prompt-gone"],
  ]);
});

test("clearing a stashed prompt bar before the next handoff leaves no stray text tab", async (t) => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  t.after(() => host.reclaim.handoffLease.clear(note));
  documents.push({
    uri: Uri.parse(note),
    isDirty: false,
    version: 1,
    getText: () => "abcdef",
    positionAt: (offset: number) => new Position(0, offset),
  } as TextEditor["document"]);
  const vscodian = vscodianTab();
  // The reader closed the mirror with Ctrl+W: its prompt bar id is stashed.
  await surface.dismiss(note, { restore: false, promptId: "prompt-stale" });
  vscode.window.activeTextEditor = undefined;

  // The next Chat clears it first, which has to show the note as text.
  const handoff = await handOffSelection(surface, note, {
    from: 2,
    to: 4,
    text: "cd",
    version: 1,
  });
  assert.equal(handoff.ok, true);
  assert.deepEqual(commands, [
    ["aipopup.action.closePromptBar", "prompt-stale"],
  ]);
  if (!handoff.ok) {
    return;
  }

  await surface.dismiss(note, { restore: true, claim: handoff.claim });

  assert.deepEqual(group.tabs.filter(isTextTab), [], "no text tab is left");
  assert.deepEqual(group.tabs, [vscodian]);
});

test("dismiss with a promptId closes the bar in the note's editor when the mirror is gone", async () => {
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  readerTextTab();
  const claim = surface.claimMirror(note);
  vscode.window.activeTextEditor = noteEditorAt(1);

  await surface.dismiss(note, {
    restore: true,
    promptId: "prompt-here",
    claim,
  });

  assert.deepEqual(commands, [
    ["aipopup.action.closePromptBar", "prompt-here"],
  ]);
});

test("dismiss falls back to the visible note editor when none sits in the mirror's column", async () => {
  const { nativeOpeningSelection } =
    await import("../../../src/host/native-selection-open");
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = await openMirror(surface);
  const lines = Array.from({ length: 10 }, (_, i) => `Line ${i}`);
  const offsetAt = (position: Position) =>
    lines
      .slice(0, position.line)
      .reduce((length, value) => length + value.length + 1, 0) +
    position.character;
  const selection = new Range(new Position(4, 0), new Position(4, 2));
  // Only editors in other columns (or without one) are visible.
  vscode.window.activeTextEditor = undefined;
  vscode.window.visibleTextEditors = [
    {
      viewColumn: 3,
      document: {
        uri: Uri.parse(note),
        isDirty: false,
        version: 1,
        getText: () => lines.join("\n"),
        positionAt: (offset) => new Position(0, offset),
        offsetAt,
      },
      selection,
      visibleRanges: [new Range(new Position(2, 0), new Position(9, 0))],
    },
  ];

  let during: { anchor: number; head: number; topLine?: number } | undefined;
  afterCommand = () => {
    during = nativeOpeningSelection(note, 1);
  };

  await surface.dismiss(note, { restore: true, claim });

  assert.deepEqual(during, {
    anchor: offsetAt(selection.start),
    head: offsetAt(selection.end),
    topLine: 2,
  });
});

test("Search reclaim with a topLine pin keeps that exact line on openingSelection", async (t) => {
  let openedShell: PanelShell | undefined;
  const stopEditor = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
    },
    (shell) => {
      openedShell = shell;
    },
  );
  t.after(stopEditor);
  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
  };
  const tab = cursorTab();
  const editor = nativeHunkEditor(tab, 929);
  const topLine = 900;
  editor.visibleRanges = [
    new Range(new Position(topLine, 0), new Position(980, 0)),
  ];
  const stopReclaim = host.reclaim.registerReclaim();
  t.after(() => stopReclaim.dispose());
  afterCommand = () => {
    tab.input = new TabInputCustom(Uri.parse(note), viewType);
    vscode.window.activeTextEditor = undefined;
    provider.resolveCustomTextEditor(editor.document, createFakeWebviewPanel());
  };

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  await tick();

  assert.equal(openedShell?.openedFromNativeSelection, true);
  const anchor = editor.document.offsetAt!(editor.selection.start);
  const head = editor.document.offsetAt!(editor.selection.end);
  assert.deepEqual(openedShell?.openingSelection, {
    anchor,
    head,
    topLine,
  });
});

function editMirror() {
  vscodianTab();
  const tab = cursorTab();
  tab.input = new TabInputText(Uri.parse(note));
  const editor: TextEditor = {
    document: {
      uri: Uri.parse(note),
      isDirty: false,
      version: 1,
      getText: () => "",
      positionAt: (offset) => new Position(0, offset),
    },
    selection: new Range(new Position(0, 0), new Position(0, 0)),
    visibleRanges: [new Range(new Position(10, 0), new Position(30, 0))],
  };
  vscode.window.activeTextEditor = editor;
  return editor;
}

/**
 * Cursor's Edit opened the note's text tab (`editMirror`) and the handoff's
 * claim holds it. A text tab a test made before this is the reader's.
 */
async function claimedEditMirror() {
  const claim = host.cursorHandoff
    .createCursorHandoffSurface()
    .claimMirror(note);
  const editor = await claim.track(async () => {
    const shown = editMirror();
    tabsChanged.fire({ opened: [group.tabs.at(-1)!], changed: [], closed: [] });
    return shown;
  });
  claim.release();
  return { claim, editor };
}

function fakePromptProbe(initiallyVisible = false) {
  const listeners = new Set<(visible: boolean) => void>();
  return {
    visible: initiallyVisible,
    listeners,
    onVisibilityChanged(listener: (visible: boolean) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    change(visible: boolean) {
      this.visible = visible;
      for (const listener of listeners) {
        listener(visible);
      }
    },
  };
}

for (const dismissal of ["X", "Esc"] as const) {
  test(`Edit-end when-probe detects ${dismissal} with the same active editor and 46 visible lines`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setInterval"] });
    const { claim, editor } = await claimedEditMirror();
    editor.visibleRanges = [new Range(new Position(0, 0), new Position(45, 0))];
    const probe = fakePromptProbe();
    let ended = 0;
    const watcher = host.cursorHandoff
      .createCursorHandoffSurface()
      .watchEditEnd(note, () => ended++, probe, claim);
    t.after(() => watcher.dispose());
    probe.change(false);
    assert.equal(ended, 0, "an initially hidden probe is not completion");
    probe.change(true);
    t.mock.timers.tick(9000);
    assert.equal(ended, 0, "the open prompt keeps its mirror");
    probe.change(false);
    assert.equal(ended, 1);
    assert.equal(vscode.window.activeTextEditor, editor);
    probe.change(true);
    probe.change(false);
    t.mock.timers.tick(1000);
    assert.equal(ended, 1, "cleanup is one-shot");
    assert.equal(probe.listeners.size, 0);
    assert.equal(activeEditorChanged.listeners.size, 0);
    assert.equal(tabsChanged.listeners.size, 0);
    assert.deepEqual(commands, [], "observation invokes no commands");
  });
}

test("Edit-end when-probe detects a close entirely within the tab opening grace", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  const { claim } = await claimedEditMirror();
  const probe = fakePromptProbe();
  let ended = 0;
  const watcher = host.cursorHandoff
    .createCursorHandoffSurface()
    .watchEditEnd(note, () => ended++, probe, claim);
  t.after(() => watcher.dispose());
  probe.change(true);
  t.mock.timers.tick(100);
  probe.change(false);
  assert.equal(ended, 1);
});

test("Edit-end when-probe accepts an already visible prompt at registration", async (t) => {
  const { claim } = await claimedEditMirror();
  const probe = fakePromptProbe(true);
  let ended = 0;
  const watcher = host.cursorHandoff
    .createCursorHandoffSurface()
    .watchEditEnd(note, () => ended++, probe, claim);
  t.after(() => watcher.dispose());
  assert.equal(ended, 0);
  probe.change(false);
  assert.equal(ended, 1);
});

test("Edit-end waits through focus cycles and viewport changes while the probe stays visible", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  const { claim, editor } = await claimedEditMirror();
  const probe = fakePromptProbe();
  let ended = 0;
  const watcher = host.cursorHandoff
    .createCursorHandoffSurface()
    .watchEditEnd(note, () => ended++, probe, claim);
  t.after(() => watcher.dispose());
  probe.change(true);
  t.mock.timers.tick(500);
  vscode.window.activeTextEditor = undefined;
  activeEditorChanged.fire(undefined);
  t.mock.timers.tick(500);
  vscode.window.activeTextEditor = editor;
  activeEditorChanged.fire(editor);
  editor.visibleRanges = [new Range(new Position(10, 0), new Position(45, 0))];
  visibleRangesChanged.fire({ textEditor: editor });
  t.mock.timers.tick(1000);
  assert.equal(
    ended,
    0,
    "focus and capacity guesses cannot dismiss an open prompt",
  );
  probe.change(false);
  assert.equal(ended, 1);
});

test("Edit-end tab backup ignores the show transition during opening grace", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  const { claim } = await claimedEditMirror();
  const probe = fakePromptProbe();
  let ended = 0;
  let restore: boolean | undefined;
  const watcher = host.cursorHandoff.createCursorHandoffSurface().watchEditEnd(
    note,
    (end) => {
      ended++;
      restore = end.restore;
    },
    probe,
    claim,
  );
  t.after(() => watcher.dispose());
  group.activeTab = group.tabs[0];
  tabsChanged.fire({ opened: [], changed: [], closed: [] });
  t.mock.timers.tick(499);
  assert.equal(ended, 0);
  // Grace ends; interval schedules leave. Nested mock timers need a later tick.
  t.mock.timers.tick(1);
  t.mock.timers.tick(50);
  assert.equal(ended, 1);
  assert.equal(restore, true, "mirror still open after tab switch → restore");
});

for (const hardEnd of [
  "closed tab",
  "other editor",
  "custom sibling",
  "other tab with stale editor",
] as const) {
  test(`Edit-end watcher observes ${hardEnd} even without a tab event`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
    const { claim, editor } = await claimedEditMirror();
    let ended = 0;
    let restore: boolean | undefined;
    const watcher = host.cursorHandoff
      .createCursorHandoffSurface()
      .watchEditEnd(
        note,
        (end) => {
          ended++;
          restore = end.restore;
        },
        fakePromptProbe(),
        claim,
      );
    t.after(() => watcher.dispose());
    t.mock.timers.tick(500);
    if (hardEnd === "closed tab") {
      group.tabs = [];
      group.activeTab = undefined;
    } else if (hardEnd === "other editor") {
      vscode.window.activeTextEditor = {
        ...editor,
        document: { ...editor.document, uri: Uri.parse("file:///other.md") },
      };
    } else {
      group.activeTab = group.tabs[0];
      if (hardEnd === "custom sibling") {
        vscode.window.activeTextEditor = undefined;
      }
    }
    // Poll sample then leave settle (nested mock timers need separate ticks).
    t.mock.timers.tick(250);
    if (hardEnd !== "closed tab") {
      t.mock.timers.tick(50);
    }
    assert.equal(ended, 1);
    assert.equal(restore, hardEnd !== "closed tab");
  });
}

test("Edit-end treats a closed mirror tab as reader-closed without restore", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  const { claim } = await claimedEditMirror();
  let ended = 0;
  let restore: boolean | undefined;
  const watcher = host.cursorHandoff.createCursorHandoffSurface().watchEditEnd(
    note,
    (end) => {
      ended++;
      restore = end.restore;
    },
    fakePromptProbe(),
    claim,
  );
  t.after(() => watcher.dispose());
  t.mock.timers.tick(500);
  const mirror = group.tabs.find((tab) => tab.input instanceof TabInputText)!;
  group.tabs = group.tabs.filter((tab) => tab !== mirror);
  group.activeTab = group.tabs[0];
  tabsChanged.fire({ opened: [], changed: [], closed: [mirror] });
  assert.equal(ended, 1);
  assert.equal(restore, false);
});

test("Edit-end leave that loses the mirror before settle does not restore", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  const { claim } = await claimedEditMirror();
  let ended = 0;
  let restore: boolean | undefined;
  const watcher = host.cursorHandoff.createCursorHandoffSurface().watchEditEnd(
    note,
    (end) => {
      ended++;
      restore = end.restore;
    },
    fakePromptProbe(),
    claim,
  );
  t.after(() => watcher.dispose());
  t.mock.timers.tick(500);
  const mirror = group.tabs.find((tab) => tab.input instanceof TabInputText)!;
  group.activeTab = group.tabs[0];
  tabsChanged.fire({ opened: [], changed: [], closed: [] });
  // Ctrl+W race: active tab left, then mirror removed before settle (50ms).
  t.mock.timers.tick(49);
  assert.equal(ended, 0, "leave is settling");
  group.tabs = group.tabs.filter((tab) => tab !== mirror);
  group.activeTab = group.tabs[0];
  t.mock.timers.tick(1);
  assert.equal(ended, 1);
  assert.equal(restore, false);
});

/**
 * The Edit-end watcher beside a text tab of the note the reader had before the
 * handoff, in another group: the claim's mirror sits in the first group.
 */
async function watchBesideReaderTab(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  const beside = addColumn(2);
  const reader = openTextTab(beside);
  const { claim } = await claimedEditMirror();
  const mirror = group.tabs.find(isTextTab)!;
  const end: { count: number; restore?: boolean } = { count: 0 };
  const watcher = host.cursorHandoff.createCursorHandoffSurface().watchEditEnd(
    note,
    ({ restore }) => {
      end.count++;
      end.restore = restore;
    },
    fakePromptProbe(),
    claim,
  );
  t.after(() => watcher.dispose());
  t.mock.timers.tick(500);
  return { beside, reader, mirror, end };
}

test("Edit-end does not end when the reader closes their own text tab of the note", async (t) => {
  const { beside, reader, end } = await watchBesideReaderTab(t);
  beside.tabs = [];
  beside.activeTab = undefined;
  tabsChanged.fire({ opened: [], changed: [], closed: [reader] });
  t.mock.timers.tick(1000);
  assert.equal(end.count, 0, "the reader's tab was never the mirror");
});

test("Edit-end ends as left when the reader goes to their own text tab of the note", async (t) => {
  const { beside, reader, end } = await watchBesideReaderTab(t);
  vscode.window.tabGroups.activeTabGroup = beside;
  beside.activeTab = reader;
  // Poll sample then leave settle (nested mock timers need separate ticks).
  t.mock.timers.tick(250);
  t.mock.timers.tick(50);
  assert.equal(end.count, 1, "the note's text editor alone is not the mirror");
  assert.equal(end.restore, true, "the mirror is still open to dismiss");
});

test("Edit-end ends as reader-closed when only the reader's text tab of the note is left", async (t) => {
  const { reader, mirror, end } = await watchBesideReaderTab(t);
  group.tabs = group.tabs.filter((tab) => tab !== mirror);
  group.activeTab = group.tabs[0];
  t.mock.timers.tick(250);
  assert.equal(end.count, 1, "the reader's tab does not keep the Edit alive");
  assert.equal(end.restore, false);
  assert.equal(reader.group.tabs.includes(reader), true);
});

/**
 * The Edit ran in a text tab of the note the reader already had: show()
 * reused it (same group) or revealed it (`workbench.editor.revealIfOpen`), so
 * the handoff's claim holds no tab. `away` is where the reader goes to leave.
 */
async function watchReusedReaderTab(t: TestContext, inOtherGroup: boolean) {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const away = vscodianTab();
  let reader: Tab;
  if (inOtherGroup) {
    reader = openTextTab(addColumn(2));
    revealIfOpen = true;
  } else {
    reader = readerTextTab();
  }
  const claim = await openMirror(surface);
  assert.equal(
    vscode.window.tabGroups.activeTabGroup.activeTab,
    reader,
    "the Edit runs in the reader's own tab",
  );
  const end: { count: number; restore?: boolean } = { count: 0 };
  const watcher = surface.watchEditEnd(
    note,
    ({ restore }) => {
      end.count++;
      end.restore = restore;
    },
    fakePromptProbe(),
    claim,
  );
  t.after(() => watcher.dispose());
  // Past the opening grace and a long while after: the Edit is still going on.
  t.mock.timers.tick(500);
  t.mock.timers.tick(5000);
  return { reader, away, end };
}

for (const where of [
  { name: "in the same group", inOtherGroup: false },
  { name: "revealed in another group", inOtherGroup: true },
]) {
  test(`Edit-end stays while the reader's own tab it ran in is active, ${where.name}, and ends without restore when the reader switches away`, async (t) => {
    const { reader, away, end } = await watchReusedReaderTab(
      t,
      where.inOtherGroup,
    );
    assert.equal(end.count, 0, "the control stays while the tab is active");

    vscode.window.tabGroups.activeTabGroup = group;
    group.activeTab = away;
    vscode.window.activeTextEditor = undefined;
    // Poll sample then leave settle (nested mock timers need separate ticks).
    t.mock.timers.tick(250);
    t.mock.timers.tick(50);
    assert.equal(end.count, 1, "leaving the tab ends the Edit");
    assert.equal(end.restore, false, "nothing of the reader's to restore");
    assert.equal(
      vscode.window.tabGroups.all.some((tab) => tab.tabs.includes(reader)),
      true,
      "the reader's tab is still open",
    );
  });
}

for (const leave of [
  "close temporary tab",
  "switch to temporary tab",
] as const) {
  test(`fallback Edit in a reused reader tab ignores the failed attempt's tab: ${leave}`, async (t) => {
    t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
    const surface = host.cursorHandoff.createCursorHandoffSurface();
    const reader = readerTextTab();
    const beside = addColumn(2);
    const claim = surface.claimMirror(note);
    await claim.track(async () => {
      vscode.window.tabGroups.activeTabGroup = beside;
      tabsChanged.fire({
        opened: [openTextTab(beside)],
        closed: [],
        changed: [],
      });
      return undefined; // Override opened a text tab but returned no prompt.
    });
    const temporary = beside.activeTab!;
    vscode.window.tabGroups.activeTabGroup = group;
    await surface.show(await surface.open(note), mirrorRange, claim);
    assert.equal(group.activeTab, reader);
    const ends: { restore: boolean }[] = [];
    const watcher = surface.watchEditEnd(
      note,
      (end) => ends.push(end),
      fakePromptProbe(),
      claim,
    );
    t.after(() => watcher.dispose());
    t.mock.timers.tick(500);
    t.mock.timers.tick(50);
    assert.equal(ends.length, 0, "the fallback Edit is still active");

    if (leave === "close temporary tab") {
      beside.tabs = [];
      beside.activeTab = undefined;
      tabsChanged.fire({ opened: [], closed: [temporary], changed: [] });
      assert.equal(
        ends.length,
        0,
        "closing the failed attempt's tab does not end Edit",
      );
      vscodianTab();
    } else {
      vscode.window.tabGroups.activeTabGroup = beside;
    }
    t.mock.timers.tick(250);
    t.mock.timers.tick(50);
    assert.deepEqual(
      ends,
      [{ restore: false }],
      "leaving the reused tab ends Edit",
    );
    await surface.dismiss(note, { ...ends[0], claim });
    assert.ok(group.tabs.includes(reader), "the dirty reader tab survives");
    assert.deepEqual(beside.tabs, [], "no temporary tab remains");
  });
}

test("Edit-end stays while the reader's own tab it ran in is open, and ends without restore when the reader closes it", async (t) => {
  const { reader, away, end } = await watchReusedReaderTab(t, false);
  assert.equal(end.count, 0);

  group.tabs = group.tabs.filter((tab) => tab !== reader);
  group.activeTab = away;
  tabsChanged.fire({ opened: [], changed: [], closed: [reader] });
  assert.equal(end.count, 1);
  assert.equal(end.restore, false);
});

test("Edit-end has no tab to watch when the handoff opened none and no reader tab is active", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  vscodianTab();
  const reader = openTextTab(addColumn(2));
  vscode.window.tabGroups.activeTabGroup = group;
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = surface.claimMirror(note);
  await claim.track(async () => undefined);
  let restore: boolean | undefined;
  let ended = 0;
  const watcher = surface.watchEditEnd(
    note,
    (end) => {
      ended++;
      restore = end.restore;
    },
    fakePromptProbe(),
    claim,
  );
  t.after(() => watcher.dispose());
  t.mock.timers.tick(499);
  assert.equal(ended, 0, "the opening grace comes first");
  t.mock.timers.tick(251);
  assert.equal(ended, 1, "an inactive reader tab is not the Edit's tab");
  assert.equal(restore, false);
  assert.equal(reader.group.tabs.includes(reader), true);
});

test("Edit-end watches a late tab during the opening grace without owning it", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  const claim = surface.claimMirror(note);
  await claim.track(async () => undefined);
  let ended = 0;
  const watcher = surface.watchEditEnd(
    note,
    () => ended++,
    fakePromptProbe(),
    claim,
  );
  t.after(() => watcher.dispose());
  t.mock.timers.tick(300);
  const mirror = openTextTab(group);
  tabsChanged.fire({ opened: [mirror], changed: [], closed: [] });
  t.mock.timers.tick(1500);
  assert.equal(ended, 0, "the late tab keeps the Edit alive");
  await surface.dismiss(note, { claim });
  assert.deepEqual(group.tabs, [mirror], "watching does not grant ownership");
});

test("Edit-end watcher cancellation removes listeners and its interval", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  const { claim, editor } = await claimedEditMirror();
  const probe = fakePromptProbe();
  let ended = 0;
  const watcher = host.cursorHandoff
    .createCursorHandoffSurface()
    .watchEditEnd(note, () => ended++, probe, claim);
  vscode.window.activeTextEditor = undefined;
  t.mock.timers.tick(500);
  probe.change(true);
  watcher.dispose();
  watcher.dispose();
  probe.change(false);
  vscode.window.activeTextEditor = editor;
  activeEditorChanged.fire(editor);
  group.tabs = [];
  t.mock.timers.tick(2000);
  assert.equal(ended, 0);
  assert.equal(probe.listeners.size, 0);
  assert.equal(visibleRangesChanged.listeners.size, 0);
  assert.equal(tabsChanged.listeners.size, 0);
});

test("Cursor handoff surface reads live editor state and checks native editor identity", async (t) => {
  const document: TextEditor["document"] = {
    uri: Uri.parse(note),
    isDirty: true,
    version: 1,
    getText: () => "abcdef",
    positionAt: (offset) => new Position(0, offset),
  };
  documents.push(document);
  const surface = host.cursorHandoff.createCursorHandoffSurface();
  t.after(() => host.reclaim.handoffLease.clear(note));
  const selection = { from: 2, to: 4, text: "cd", version: 1 };
  const handoff = await handOffSelection(surface, note, selection);
  assert.equal(handoff.ok, true);
  if (!handoff.ok) {
    return;
  }
  const native = vscode.window.activeTextEditor;
  assert.ok(native);
  assert.equal(host.reclaim.handoffLease.has(note), true);
  const opened = await surface.open(note);
  document.version++;
  assert.equal(opened.version, 2, "open must also expose the live version");
  assert.deepEqual(confirmActiveEditor(handoff.editor, note, selection), {
    ok: false,
    reason: "changed",
  });

  document.version = 1;
  const mirrored = native.selection;
  native.selection = new Range(new Position(0, 0), new Position(0, 1));
  assert.deepEqual(confirmActiveEditor(handoff.editor, note, selection), {
    ok: false,
    reason: "inactive",
  });
  native.selection = mirrored;
  assert.equal(confirmActiveEditor(handoff.editor, note, selection).ok, true);

  // Another editor of the same document and range is still a different tab.
  vscode.window.activeTextEditor = { document, selection: mirrored };
  assert.equal(handoff.editor.isActive(), false);
  assert.deepEqual(confirmActiveEditor(handoff.editor, note, selection), {
    ok: false,
    reason: "inactive",
  });
  vscode.window.activeTextEditor = undefined;
  assert.equal(handoff.editor.isActive(), false);
  handoff.lease.release();
  assert.equal(host.reclaim.handoffLease.has(note), false);
});

test("ambiguous basenames, known previews and diffs are not reclaimed", async (t) => {
  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());
  const vscodian = vscodianTab();
  documents.push({
    uri: Uri.parse(note.replace("/vault/", "/other/")),
    isDirty: true,
  });
  const markdown = switchInPlace(vscodian, undefined);
  const preview = switchInPlace(
    markdown,
    new TabInputCustom(Uri.parse(note), "another.preview"),
  );
  switchInPlace(preview, {
    original: Uri.parse(note),
    modified: Uri.parse(note),
  });
  await tick();
  assert.deepEqual(warmed, []);
  assert.deepEqual(commands, []);
});

for (const gate of ["reclaim disabled", "unassociated", "bypassed"] as const) {
  test(`an input-less Cursor tab stays in place when ${gate}`, async (t) => {
    if (gate === "reclaim disabled") {
      settings.set(`vscodian.markdown.editor.reclaimTextEditor:${note}`, "off");
    } else if (gate === "unassociated") {
      settings.set(`workbench.editorAssociations:${note}`, {
        "*.md": "default",
      });
    } else {
      host.reclaim.textBypass.allow(note);
    }
    const stop = host.reclaim.registerReclaim();
    t.after(() => stop.dispose());
    switchToCursorMarkdown();
    await tick();
    assert.deepEqual(warmed, []);
    assert.deepEqual(commands, []);
  });
}

test("document-open warming reissues an already-open dirty note and deduplicates pending events", async (t) => {
  const release = delayWarm();
  t.after(release);
  const stop = host.warm.registerDocumentWarm();
  t.after(() => stop.dispose());
  const document = { uri: Uri.parse(note), isDirty: true };
  documents.push(document);
  opened.fire(document);
  opened.fire(document);
  assert.deepEqual(warmed, [note]);
  release();
  await tick();
  assert.equal(document.isDirty, true);
  stop.dispose();
  opened.fire(document);
  assert.deepEqual(warmed, [note]);
});

test("activation warms already-open Markdown notes with per-URI settings", async (t) => {
  const disabled = note.replace(".md", ".markdown");
  settings.set(`vscodian.markdown.editor.warmTextDocument:${disabled}`, "off");
  for (const uri of [note, disabled, "file:///vault/a.ts", "git:/vault/a.md"]) {
    documents.push({ uri: Uri.parse(uri), isDirty: true });
  }
  const stop = host.warm.registerDocumentWarm();
  t.after(() => stop.dispose());
  await tick();
  assert.deepEqual(warmed, [note]);
});

test("watcher warming does not recursively warm the document-open event it creates", async (t) => {
  const stop = host.warm.registerDocumentWarm();
  t.after(() => stop.dispose());
  changedFile.fire(Uri.parse(note));
  await tick();
  assert.deepEqual(warmed, [note]);
});

for (const gate of ["off", "non-Cursor auto"] as const) {
  test(`proactive document-open warming respects ${gate}`, async (t) => {
    if (gate === "off") {
      settings.set("vscodian.markdown.editor.warmTextDocument", "off");
    } else {
      vscode.env.appName = "Visual Studio Code";
    }
    const stop = host.warm.registerDocumentWarm();
    t.after(() => stop.dispose());
    opened.fire({ uri: Uri.parse(note), isDirty: true });
    await tick();
    assert.deepEqual(warmed, []);
  });
}

for (const route of [
  "workbench string",
  "workbench URI",
  "public API",
] as const) {
  test(`${route} awaits document warming before openWith`, async (t) => {
    const release = delayWarm();
    t.after(release);
    const uri = Uri.parse(note) as unknown as NativeUri;
    const open =
      route === "public API"
        ? host.api
            .nativePlatform("test.vscodian")
            .open(uri, { preserveFocus: true })
        : host.commands
            .createHostCommands()
            .execute(
              "vscode.openWith",
              route === "workbench string" ? note : uri,
              viewType,
            );
    assert.deepEqual(warmed, [note]);
    assert.deepEqual(commands, []);
    release();
    await open;
    assert.equal(commands[0]?.[0], "vscode.openWith");
    assert.equal(commands[0]?.[1], note);
    assert.equal(commands[0]?.[2], viewType);
  });
}

test("Open as Text remains bypassed without warming", async () => {
  await host.commands
    .createHostCommands()
    .execute("vscode.openWith", note, "default");
  assert.deepEqual(warmed, []);
  assert.equal(host.reclaim.textBypass.has(note), true);
});

function nativeHunkEditor(tab: Tab, line = 929, eol = "\n"): TextEditor {
  const lines = Array.from({ length: 1000 }, (_, index) => `Line ${index + 1}`);
  const editor = {
    viewColumn: tab.group.viewColumn,
    document: {
      uri: Uri.parse(note),
      isDirty: true,
      version: 1,
      getText: () => lines.join(eol),
      positionAt: (offset: number) => new Position(0, offset),
      offsetAt: (position: Position) =>
        lines
          .slice(0, position.line)
          .reduce((length, value) => length + value.length + eol.length, 0) +
        position.character,
    },
    selection: new Range(new Position(line, 0), new Position(line + 2, 4)),
  };
  tab.input = new TabInputText(Uri.parse(note));
  vscode.window.activeTextEditor = editor;
  return editor;
}

function hunkDestination(tab: Tab, reused = false) {
  const calls: number[] = [];
  const ranges: { at: number; to?: number }[] = [];
  const shell = {
    id: "destination",
    column: 1,
    document: { uri: note },
    active: () => tab.input instanceof TabInputCustom,
  } as PanelShell;
  const sibling = { ...shell, id: "sibling", column: 2, active: () => false };
  const panels = reused ? [sibling, shell] : [sibling];
  const navigation = host.navigation.createNavigation(() => panels);
  const reveal = {
    id: shell.id,
    uri: note,
    active: shell.active,
    async reveal(target, token) {
      if (!token.cancelled) {
        calls.push(target.at!);
        ranges.push({
          at: target.at!,
          ...(target.to !== undefined ? { to: target.to } : {}),
        });
      }
      return !token.cancelled;
    },
  } satisfies RevealPanel;
  navigation.registerReveal({
    ...reveal,
    id: sibling.id,
    reveal: async () => {
      assert.fail("same-URI sibling received the reveal");
    },
  });
  afterCommand = () => {
    tab.input = new TabInputCustom(Uri.parse(note), viewType);
    vscode.window.activeTextEditor = undefined;
    if (!panels.includes(shell)) {
      panels.push(shell);
    }
  };
  return {
    navigation,
    calls,
    ranges,
    ready: () => navigation.registerReveal(reveal),
  };
}

for (const reused of [false, true]) {
  test(`hunk open transfers the selection start into the ${reused ? "existing" : "new"} exact panel`, async (t) => {
    const tab = cursorTab();
    const destination = hunkDestination(tab, reused);
    const stop = host.reclaim.registerReclaim(destination.navigation);
    const editor = nativeHunkEditor(tab);
    t.after(() => stop.dispose());
    destination.ready();
    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    assert.deepEqual(warmed, []);
    assert.equal(
      commands.length,
      1,
      "loaded text starts openWith synchronously",
    );
    await tick();
    assert.deepEqual(destination.calls, [
      editor.document.getText().indexOf("Line 930\n"),
    ]);
    assert.equal(commands.length, 1);
    assert.ok(group.tabs.includes(tab), "dirty native document survives");
  });
}

test("a cold hunk open waits for reveal registration and leaves no replay for recreation", async (t) => {
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  const editor = nativeHunkEditor(tab, 947, "\r\n");
  t.after(() => stop.dispose());
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
  assert.deepEqual(destination.calls, []);
  const unregister = destination.ready();
  await tick();
  assert.deepEqual(destination.calls, [
    editor.document.getText().replaceAll("\r\n", "\n").indexOf("Line 948\n"),
  ]);
  unregister();
  destination.ready();
  await tick();
  assert.equal(destination.calls.length, 1);
});

test("a hunk selection exposed by late native activation survives an in-flight openWith", async (t) => {
  let finishOpen = () => {};
  const opening = new Promise<void>((resolve) => {
    finishOpen = resolve;
  });
  t.after(finishOpen);
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const completeOpen = afterCommand;
  afterCommand = async () => {
    await opening;
    await completeOpen?.();
  };
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
  const editor = nativeHunkEditor(tab, 947);
  activeEditorChanged.fire(editor);
  finishOpen();
  await tick();
  assert.deepEqual(destination.calls, [
    editor.document.getText().indexOf("Line 948\n"),
  ]);
  assert.equal(commands.length, 1);
});

test("a Search selection applied after text activation updates the in-flight open", async (t) => {
  let finishOpen = () => {};
  const opening = new Promise<void>((resolve) => {
    finishOpen = resolve;
  });
  t.after(finishOpen);
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const completeOpen = afterCommand;
  afterCommand = async () => {
    await opening;
    await completeOpen?.();
  };
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  const editor = nativeHunkEditor(tab, 0);
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);

  const selected = nativeHunkEditor(tab, 947);
  selectionChanged.fire({ textEditor: selected });
  finishOpen();
  await tick();

  assert.deepEqual(destination.ranges, [
    {
      at: selected.document.getText().indexOf("Line 948\n"),
      to: selected.document.getText().indexOf("Line 950\n") + 4,
    },
  ]);
  assert.equal(
    editor.document.uri.toString(),
    selected.document.uri.toString(),
  );
});

test("a caret at the start does not reclaim before Search applies its range", async (t) => {
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  const editor = nativeHunkEditor(tab, 0);
  editor.selection = new Range(new Position(0, 0), new Position(0, 0));
  destination.ready();

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.deepEqual(commands, [], "an initial caret is not the Search match");

  const lines = editor.document.getText().split("\n");
  const at = lines
    .slice(0, 1)
    .reduce((length, line) => length + line.length + 1, 0);
  editor.selection = new Range(new Position(1, 0), new Position(1, 4));
  selectionChanged.fire({ textEditor: editor });
  await tick();

  assert.deepEqual(destination.ranges, [{ at, to: at + 4 }]);
});

test("a plain open reclaims one settle after the text editor reports, not after the full wait", async (t) => {
  // Quick Open, the Explorer and links apply no range: waiting the whole
  // report timeout for one only delays the note's VSCodian tab.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  const editor = nativeHunkEditor(tab, 0);
  editor.selection = new Range(new Position(0, 0), new Position(0, 0));
  destination.ready();

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  t.mock.timers.tick(0);
  await tick();
  assert.deepEqual(commands, [], "the range gets a settle first");
  t.mock.timers.tick(39);
  await tick();
  assert.deepEqual(commands, [], "still inside the settle");
  t.mock.timers.tick(1);
  await tick();

  assert.equal(commands.length, 1);
  assert.equal(commands[0]?.[0], "vscode.openWith");
  assert.deepEqual(destination.ranges, [{ at: 0 }], "a caret, not a match");
});

test("a Search range arriving inside the settle opens with that range", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  const editor = nativeHunkEditor(tab, 0);
  editor.selection = new Range(new Position(0, 0), new Position(0, 0));
  destination.ready();

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  t.mock.timers.tick(0);
  await tick();
  t.mock.timers.tick(30);
  assert.deepEqual(commands, []);
  editor.selection = new Range(new Position(947, 0), new Position(949, 4));
  selectionChanged.fire({ textEditor: editor });
  await tick();

  const text = editor.document.getText();
  assert.deepEqual(destination.ranges, [
    { at: text.indexOf("Line 948\n"), to: text.indexOf("Line 950\n") + 4 },
  ]);
});

test("a text tab whose editor never reports waits the full report timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  nativeHunkEditor(tab, 0);
  destination.ready();
  vscode.window.activeTextEditor = undefined;

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  t.mock.timers.tick(249);
  await tick();
  assert.deepEqual(commands, []);
  t.mock.timers.tick(1);
  await tick();

  assert.equal(commands.length, 1);
  assert.equal(commands[0]?.[0], "vscode.openWith");
});

test("with VSCodian associated directly, a text tab is not held for a Search range", async (t) => {
  // Use VSCodian for Markdown associates VSCodian itself: the flag stays set, but a
  // text tab is one someone chose, so the Search selection wait must not run.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("vscodian.markdown.editor.reclaimInPlaceTextEditor", true);
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  switchToText();
  await tick();
  assert.equal(commands.length, 1, "reclaimed at once, with no 250 ms wait");
  assert.equal(commands[0]?.[2], viewType);
});

test("a default association without the workspace route keeps the text editor", async (t) => {
  // VSCodian is Markdown's default editor, so "*.md": "default" is how someone
  // keeps VS Code's text editor: it is never healed into VSCodian's route.
  const state = memento();
  state.values.set("vscodian.reclaim.readerText", [note]);
  settings.set("workbench.editorAssociations", {
    "*.md": "default",
    "*.markdown": "default",
  });
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  assert.equal(state.values.has(MARKDOWN_WORKSPACE_EDITOR_KEY), false);
  assert.deepEqual(state.values.get("vscodian.reclaim.readerText"), [note]);

  tab.input = new TabInputText(Uri.parse(note));
  nativeHunkEditor(tab, 947);
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();

  assert.deepEqual(commands, []);
  assert.deepEqual(destination.ranges, []);
});

test("a note an association keeps as text does not permanently stick via readerText", async (t) => {
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  const state = memento();
  const stop = host.reclaim.registerReclaim(undefined, state as never);
  t.after(() => stop.dispose());
  const tab = cursorTab();
  tab.input = new TabInputText(Uri.parse(note));
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.deepEqual(commands, []);
  assert.equal(state.values.has("vscodian.reclaim.readerText"), false);
});

test("a new Search tab settles its selection before custom-editor handoff", async (t) => {
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  tab.input = new TabInputText(Uri.parse(note));
  nativeHunkEditor(tab, 0);
  destination.ready();
  vscode.window.activeTextEditor = undefined;

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  assert.deepEqual(
    commands,
    [],
    "Search must finish applying its editor range",
  );
  const selected = nativeHunkEditor(tab, 947);
  await new Promise<void>((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(destination.ranges, [
    {
      at: selected.document.getText().indexOf("Line 948\n"),
      to: selected.document.getText().indexOf("Line 950\n") + 4,
    },
  ]);
});

test("hunk transfer leaves another clean native tab of the same note open", async (t) => {
  const tab = cursorTab();
  const destination = hunkDestination(tab, true);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  nativeHunkEditor(tab);
  // A group holds one text tab per note, so the other one is in another group.
  const beside = { viewColumn: 2, tabs: [] as Tab[], activeTab: undefined };
  const sibling: Tab = { ...tab, isDirty: false, group: beside };
  beside.tabs.push(sibling);
  vscode.window.tabGroups.all.push(beside);
  const closed: Tab[] = [];
  const close = vscode.window.tabGroups.close;
  vscode.window.tabGroups.close = async (candidate: Tab) => {
    closed.push(candidate);
    await close(candidate);
  };
  t.after(() => {
    vscode.window.tabGroups.close = close;
  });
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(destination.calls.length, 1);
  assert.equal(
    closed.includes(sibling),
    false,
    "only the transferred native tab may close",
  );
});

test("command selection on a reused native tab reveals without a tab event, including repeated hunks", async (t) => {
  const tab = cursorTab();
  const editor = nativeHunkEditor(tab);
  const destination = hunkDestination(tab, true);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  destination.ready();
  selectionChanged.fire({ textEditor: editor, kind: 3 });
  await tick();
  const next = nativeHunkEditor(tab, 947);
  selectionChanged.fire({ textEditor: next, kind: 3 });
  await tick();
  assert.deepEqual(destination.calls, [
    editor.document.getText().indexOf("Line 930\n"),
    next.document.getText().indexOf("Line 948\n"),
  ]);
  assert.equal(commands.length, 2);
});

test("a second hunk during reveal readiness supersedes the in-flight offset", async (t) => {
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  const first = nativeHunkEditor(tab);
  t.after(() => stop.dispose());
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1, "first transfer awaits reveal registration");
  assert.equal(destination.calls.length, 0);
  const next = nativeHunkEditor(tab, 947);
  selectionChanged.fire({ textEditor: next, kind: 3 });
  destination.ready();
  await tick();
  assert.deepEqual(destination.calls, [
    next.document.getText().indexOf("Line 948\n"),
  ]);
  assert.equal(
    destination.calls.includes(first.document.getText().indexOf("Line 930\n")),
    false,
    "superseded first offset must not apply",
  );
  assert.equal(commands.length, 2);
});

test("a second hunk after tab rebuild supersedes the pending reclaim", async (t) => {
  // pending keyed by Tab would miss after rebuild: refresh/supersede no-ops and
  // a second openWith starts beside the first. uri+column keys keep both paths.
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  nativeHunkEditor(tab);
  t.after(() => stop.dispose());
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1, "first transfer awaits reveal registration");
  rebuildTabModel();
  const live = group.activeTab!;
  const next = nativeHunkEditor(live, 947);
  selectionChanged.fire({ textEditor: next, kind: 3 });
  destination.ready();
  await tick();
  assert.deepEqual(destination.calls, [
    next.document.getText().indexOf("Line 948\n"),
  ]);
  assert.equal(
    commands.length,
    2,
    "rebuild must not leave a stale pending that blocks supersede",
  );
});

for (const optOut of ["Open as Text", "Cursor Edit lease"] as const) {
  test(`${optOut} during reveal readiness keeps the clean native tab open`, async (t) => {
    const tab = cursorTab();
    tab.isDirty = false;
    documents.find((document) => document.uri.toString() === note)!.isDirty =
      false;
    let releaseReveal = () => {};
    const held = new Promise<void>((resolve) => {
      releaseReveal = resolve;
    });
    t.after(releaseReveal);
    const shell = {
      id: "destination",
      column: 1,
      document: { uri: note },
      active: () => true,
    } as PanelShell;
    const panels = [shell];
    const navigation = host.navigation.createNavigation(() => panels);
    const stop = host.reclaim.registerReclaim(navigation);
    t.after(() => stop.dispose());
    nativeHunkEditor(tab);
    tab.isDirty = false;
    navigation.registerReveal({
      id: shell.id,
      uri: note,
      active: () => true,
      async reveal(_target, token) {
        await held;
        return !token.cancelled;
      },
    });
    afterCommand = () => {
      tab.input = new TabInputCustom(Uri.parse(note), viewType);
      vscode.window.activeTextEditor = undefined;
    };
    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    await tick();
    assert.equal(commands.length, 1);
    if (optOut === "Open as Text") {
      host.reclaim.textBypass.allow(note);
    } else {
      const lease = host.reclaim.handoffLease.acquire(note);
      lease.promote();
      t.after(lease.release);
    }
    // Keep the native text tab present for cleanup to consider closing.
    tab.input = new TabInputText(Uri.parse(note));
    releaseReveal();
    await tick();
    assert.ok(
      group.tabs.includes(tab),
      "clean native tab must survive an opt-out during reveal wait",
    );
  });
}

test("Open as Text keeps the native tab even after textBypass TTL expires during reveal wait", async (t) => {
  const tab = cursorTab();
  tab.isDirty = false;
  documents.find((document) => document.uri.toString() === note)!.isDirty =
    false;
  let releaseReveal = () => {};
  const held = new Promise<void>((resolve) => {
    releaseReveal = resolve;
  });
  t.after(releaseReveal);
  const shell = {
    id: "destination",
    column: 1,
    document: { uri: note },
    active: () => true,
  } as PanelShell;
  const panels = [shell];
  const navigation = host.navigation.createNavigation(() => panels);
  const stop = host.reclaim.registerReclaim(navigation);
  t.after(() => stop.dispose());
  nativeHunkEditor(tab);
  tab.isDirty = false;
  navigation.registerReveal({
    id: shell.id,
    uri: note,
    active: () => true,
    async reveal(_target, token) {
      await held;
      return !token.cancelled;
    },
  });
  afterCommand = () => {
    tab.input = new TabInputCustom(Uri.parse(note), viewType);
    vscode.window.activeTextEditor = undefined;
  };
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(commands.length, 1);
  host.reclaim.textBypass.allow(note);
  // Let the reveal-wait watcher observe the opt-out before the TTL expires.
  await new Promise<void>((resolve) => setTimeout(resolve, 40));
  assert.equal(host.reclaim.textBypass.has(note), true);
  (
    host.reclaim.textBypass as unknown as { until: Map<string, number> }
  ).until.set(note, Date.now() - 1);
  assert.equal(host.reclaim.textBypass.has(note), false);
  tab.input = new TabInputText(Uri.parse(note));
  releaseReveal();
  await tick();
  assert.ok(
    group.tabs.includes(tab),
    "sticky keepNative must outlive textBypass TTL",
  );
});

test("a selection arriving during warming replaces the initial position without reopening twice", async (t) => {
  const release = delayWarm();
  t.after(release);
  const tab = cursorTab();
  nativeHunkEditor(tab, 0);
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  // Not materialized yet, so the transfer warms first.
  documents.length = 0;
  t.after(() => stop.dispose());
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  assert.deepEqual(warmed, [note]);
  assert.deepEqual(commands, []);
  const editor = nativeHunkEditor(tab, 947);
  selectionChanged.fire({ textEditor: editor, kind: 3 });
  release();
  await tick();
  assert.equal(commands.length, 1);
  assert.deepEqual(destination.calls, [
    editor.document.getText().indexOf("Line 948\n"),
  ]);
});

test("a reused preview tab can target another note while the first hunk is warming", async (t) => {
  const release = delayWarm();
  t.after(release);
  const navigation = host.navigation.createNavigation(() => []);
  const stop = host.reclaim.registerReclaim(navigation);
  t.after(() => stop.dispose());
  const tab = cursorTab();
  nativeHunkEditor(tab);
  // Not materialized yet, so the transfer warms first.
  documents.length = 0;
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  note = `file:///vault/Next-${serial}.md`;
  tab.label = `Next-${serial}.md`;
  const next = nativeHunkEditor(tab, 947);
  selectionChanged.fire({ textEditor: next, kind: 3 });
  release();
  await tick();
  assert.deepEqual(
    commands.map((command) => command[1]),
    [note],
  );
});

test("background tab notifications do not cancel the active panel's navigation", async (t) => {
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  nativeHunkEditor(tab);
  const active = destination.navigation.begin();
  cursorTab(`file:///vault/Other-${serial}.md`);
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  assert.equal(active.token.cancelled, false);
  assert.deepEqual(commands, []);
});

test("Open as Text during warming cancels the queued hunk transfer", async (t) => {
  const release = delayWarm();
  t.after(release);
  const tab = cursorTab();
  nativeHunkEditor(tab);
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  // Not materialized yet, so the transfer warms first.
  documents.length = 0;
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  assert.deepEqual(warmed, [note]);
  host.reclaim.textBypass.allow(note);
  release();
  await tick();
  assert.deepEqual(commands, []);
  assert.deepEqual(destination.calls, []);
});

for (const cancelledBy of ["newer navigation", "disposal"] as const) {
  test(`${cancelledBy} cancels a hunk open still warming its native document`, async (t) => {
    const release = delayWarm();
    t.after(release);
    const tab = cursorTab();
    nativeHunkEditor(tab);
    const destination = hunkDestination(tab);
    const stop = host.reclaim.registerReclaim(destination.navigation);
    t.after(() => stop.dispose());
    // Not materialized yet, so the transfer warms first.
    documents.length = 0;
    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    assert.deepEqual(warmed, [note]);
    if (cancelledBy === "disposal") {
      stop.dispose();
    } else {
      destination.navigation.begin();
    }
    release();
    await tick();
    assert.deepEqual(commands, []);
    assert.deepEqual(destination.calls, []);
  });

  test(`${cancelledBy} cancels a hunk reveal pending panel readiness`, async (t) => {
    const tab = cursorTab();
    const destination = hunkDestination(tab);
    const stop = host.reclaim.registerReclaim(destination.navigation);
    nativeHunkEditor(tab);
    t.after(() => stop.dispose());
    tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
    await tick();
    assert.equal(
      commands.length,
      1,
      "the reveal is waiting after the native open",
    );
    if (cancelledBy === "disposal") {
      stop.dispose();
    } else {
      destination.navigation.begin();
    }
    destination.ready();
    await tick();
    assert.deepEqual(destination.calls, []);
  });
}

for (const ignored of [
  "keyboard",
  "mouse",
  "background editor",
  "other group",
  "bypass",
  "lease",
  "diff",
  "disabled",
  "unassociated",
] as const) {
  test(`native hunk selection bridge ignores ${ignored}`, async (t) => {
    const tab = cursorTab();
    const editor = nativeHunkEditor(tab);
    const destination = hunkDestination(tab);
    const stop = host.reclaim.registerReclaim(destination.navigation);
    t.after(() => stop.dispose());
    let kind = 3;
    if (ignored === "keyboard") {
      kind = 1;
    }
    if (ignored === "mouse") {
      kind = 2;
    }
    if (ignored === "background editor") {
      vscode.window.activeTextEditor = { ...editor };
    }
    if (ignored === "other group") {
      editor.viewColumn = 2;
    }
    if (ignored === "bypass") {
      host.reclaim.textBypass.allow(note);
    }
    if (ignored === "lease") {
      const lease = host.reclaim.handoffLease.acquire(note);
      t.after(lease.release);
    }
    if (ignored === "diff") {
      tab.input = { original: Uri.parse(note), modified: Uri.parse(note) };
    }
    if (ignored === "disabled") {
      settings.set("vscodian.markdown.editor.reclaimTextEditor", "off");
    }
    if (ignored === "unassociated") {
      // VSCodian is the default editor; an association is how a note leaves it.
      settings.set("workbench.editorAssociations", { "*.md": "default" });
    }
    selectionChanged.fire({ textEditor: editor, kind });
    await tick();
    assert.deepEqual(commands, []);
    assert.deepEqual(destination.calls, []);
  });
}

test("hunk and search transfers preserve both start and end selection offsets [at, to]", async (t) => {
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  const editor = nativeHunkEditor(tab, 929, "\r\n");
  t.after(() => stop.dispose());
  destination.ready();
  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  const normalized = editor.document.getText().replaceAll("\r\n", "\n");
  const expectedAt = normalized.indexOf("Line 930\n");
  const expectedTo = normalized.indexOf("Line 932\n") + 4;
  assert.deepEqual(destination.ranges, [{ at: expectedAt, to: expectedTo }]);
});

test("the workspace default reclaims Search through text on VS Code", async (t) => {
  const state = memento();
  await state.update(MARKDOWN_WORKSPACE_EDITOR_KEY, true);
  settings.set("workbench.editorAssociations", { "*.md": "default" });
  vscode.env.appName = "Visual Studio Code";
  const tab = cursorTab();
  const destination = hunkDestination(tab);
  const stop = host.reclaim.registerReclaim(
    destination.navigation,
    state as never,
  );
  t.after(() => stop.dispose());
  const editor = nativeHunkEditor(tab, 929, "\r\n");
  destination.ready();

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();

  const normalized = editor.document.getText().replaceAll("\r\n", "\n");
  assert.deepEqual(destination.ranges, [
    {
      at: normalized.indexOf("Line 930\n"),
      to: normalized.indexOf("Line 932\n") + 4,
    },
  ]);
});

test("a Search reclaim marks the custom panel after native focus has cleared", async (t) => {
  let openedShell: PanelShell | undefined;
  const stopEditor = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
    },
    (shell) => {
      openedShell = shell;
    },
  );
  t.after(stopEditor);
  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
  };
  const tab = cursorTab();
  const editor = nativeHunkEditor(tab, 929);
  const stopReclaim = host.reclaim.registerReclaim();
  t.after(() => stopReclaim.dispose());
  afterCommand = () => {
    tab.input = new TabInputCustom(Uri.parse(note), viewType);
    vscode.window.activeTextEditor = undefined;
    provider.resolveCustomTextEditor(editor.document, createFakeWebviewPanel());
  };

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();
  await tick();

  assert.equal(openedShell?.openedFromNativeSelection, true);
  const anchor = editor.document.offsetAt!(editor.selection.start);
  const head = editor.document.offsetAt!(editor.selection.end);
  assert.deepEqual(openedShell?.openingSelection, { anchor, head });
});

test("repeated search jumps opening text tabs with a selection within 10s still reclaim and jump", async (t) => {
  const first = cursorTab();
  const destination = hunkDestination(first, true);
  const stop = host.reclaim.registerReclaim(destination.navigation);
  t.after(() => stop.dispose());
  destination.ready();
  const firstEditor = nativeHunkEditor(first, 100);
  tabsChanged.fire({ opened: [first], changed: [], closed: [] });
  await tick();
  assert.equal(destination.ranges.length, 1);

  const second = cursorTab();
  const secondEditor = nativeHunkEditor(second, 250);
  tabsChanged.fire({ opened: [second], changed: [], closed: [] });
  await tick();
  assert.equal(destination.ranges.length, 2);
  assert.equal(
    destination.ranges[1]?.at,
    secondEditor.document.getText().indexOf("Line 251\n"),
  );
  assert.equal(
    destination.ranges[1]?.to,
    secondEditor.document.getText().indexOf("Line 253\n") + 4,
  );
  assert.equal(
    destination.ranges[0]?.at,
    firstEditor.document.getText().indexOf("Line 101\n"),
  );
});

function createFakeDoc(uriStr: string, lines: readonly string[]) {
  const rawText = lines.join("\r\n");
  return {
    uri: Uri.parse(uriStr),
    isDirty: false,
    version: 1,
    getText: () => rawText,
    offsetAt(pos: Position) {
      return (
        lines
          .slice(0, pos.line)
          .reduce((sum, line) => sum + line.length + 2, 0) + pos.character
      );
    },
    positionAt(offset: number) {
      let remaining = offset;
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const lineLen = lines[lineIdx]!.length;
        if (remaining <= lineLen) {
          return new Position(lineIdx, remaining);
        }
        remaining -= lineLen + 2;
      }
      return new Position(lines.length - 1, lines.at(-1)?.length ?? 0);
    },
  };
}

function createFakeWebviewPanel() {
  const disposeListeners = new Set<() => void>();
  const messages = new Emitter<unknown>();
  const posted: unknown[] = [];
  let disposed = false;
  return {
    viewColumn: 1,
    active: true,
    get disposed() {
      return disposed;
    },
    posted,
    receive: (message: unknown) => messages.fire(message),
    webview: {
      options: {},
      cspSource: "vscode-webview:",
      html: "",
      postMessage: async (message: unknown) => {
        posted.push(message);
        return true;
      },
      onDidReceiveMessage: messages.event,
      asWebviewUri: (u: Uri) => u,
    },
    reveal() {},
    dispose() {
      disposed = true;
      for (const listener of [...disposeListeners]) {
        listener();
      }
    },
    onDidDispose: (listener: () => void) => {
      disposeListeners.add(listener);
      return { dispose: () => disposeListeners.delete(listener) };
    },
    onDidChangeViewState: () => ({ dispose() {} }),
  };
}

test("registerEditor enables customTextEditorNavigation and revealRange respects options.selection and preserveFocus", async (t) => {
  const extension = {
    id: "vscodian.markdown",
    extensionUri: Uri.parse("file:///ext"),
    packageJSON: { name: "vscodian", enabledApiProposals: [] as string[] },
  };
  let openedShell: PanelShell | undefined;
  const panels: PanelShell[] = [];
  const navigation = host.navigation.createNavigation(() => panels);
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extension,
      extensionUri: extension.extensionUri as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
      navigation,
    },
    (shell) => {
      openedShell = shell;
      panels.push(shell);
    },
  );
  t.after(stop);

  assert.equal(
    extension.packageJSON.enabledApiProposals.includes(
      "customTextEditorNavigation",
    ),
    true,
  );
  assert.equal(
    extension.packageJSON.enabledApiProposals.includes("customEditorMove"),
    true,
  );
  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
    resolveCustomTextEditorNavigation(
      doc: unknown,
      panel: unknown,
    ): {
      revealRange(
        range: Range,
        options?: {
          selection?: Range | undefined;
          preserveFocus?: boolean | undefined;
        },
        token?: { isCancellationRequested: boolean },
      ): Promise<void>;
    };
  };

  const lines = ["# Section Heading", "Target match token here", "Omega line"];
  const doc = createFakeDoc(note, lines);
  const fakePanel = createFakeWebviewPanel();

  const navController = provider.resolveCustomTextEditorNavigation(
    doc,
    fakePanel,
  );
  provider.resolveCustomTextEditor(doc, fakePanel);
  assert.ok(openedShell);

  const delivered: {
    fragment: string;
    at?: number;
    to?: number;
    preserveFocus?: boolean;
  }[] = [];
  const unregister = navigation.registerReveal({
    id: openedShell.id,
    uri: note,
    active: () => true,
    async reveal(target) {
      delivered.push({
        fragment: target.fragment,
        ...(target.at !== undefined ? { at: target.at } : {}),
        ...(target.to !== undefined ? { to: target.to } : {}),
        ...(target.preserveFocus ? { preserveFocus: true } : {}),
      });
      return true;
    },
  });
  t.after(unregister);

  // 1. Search match click: options.selection spans [start, end]
  const matchCol = lines[1]!.indexOf("match token");
  const matchRange = new Range(
    new Position(1, matchCol),
    new Position(1, matchCol + "match token".length),
  );
  await navController.revealRange(matchRange, {
    selection: matchRange,
    preserveFocus: false,
  });

  // 2. Outline / Breadcrumbs single-click: range spans full section, options.selection is collapsed at heading start
  const sectionRange = new Range(new Position(0, 0), new Position(2, 10));
  const collapsedHeading = new Range(new Position(0, 0), new Position(0, 0));
  await navController.revealRange(sectionRange, {
    selection: collapsedHeading,
    preserveFocus: false,
  });

  // 3. Cmd+Shift+O preview: options.selection is undefined, preserveFocus is true
  await navController.revealRange(sectionRange, {
    selection: undefined,
    preserveFocus: true,
  });

  const lfText = lines.join("\n");
  const expectedAt = lfText.indexOf("match token");
  const expectedTo = expectedAt + "match token".length;
  assert.deepEqual(delivered, [
    {
      fragment: "",
      at: expectedAt,
      to: expectedTo,
    },
    {
      fragment: "",
      at: 0,
    },
    {
      fragment: "",
      at: 0,
      preserveFocus: true,
    },
  ]);
});

test("topLine: 0 pin skips center revealNativeSelection on resolve", async (t) => {
  const { withNativeSelectionOpen, openRange } =
    await import("../../../src/host/native-selection-open");
  const panels: PanelShell[] = [];
  const navigation = host.navigation.createNavigation(() => panels);
  let openedShell: PanelShell | undefined;
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
      navigation,
    },
    (shell) => {
      openedShell = shell;
      panels.push(shell);
    },
  );
  t.after(stop);

  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
  };
  const lines = ["Heading", "Search result token", "Tail"];
  const document = createFakeDoc(note, lines);
  const panel = createFakeWebviewPanel();
  const start = lines[1]!.indexOf("result");
  const selection = new Range(
    new Position(1, start),
    new Position(1, start + "result token".length),
  );
  // Live selection would otherwise trigger a center reveal.
  vscode.window.activeTextEditor = {
    document,
    selection,
    viewColumn: 1,
  };

  const source = lines.join("\n");
  const at = source.indexOf("result token");
  const to = at + "result token".length;
  const received: { at?: number; to?: number }[] = [];

  await withNativeSelectionOpen(
    note,
    1,
    () => openRange({ at, to, topLine: 0 }),
    async () => {
      provider.resolveCustomTextEditor(document, panel);
      assert.ok(openedShell);
      assert.deepEqual(openedShell.openingSelection, {
        anchor: at,
        head: to,
        topLine: 0,
      });
      const unregister = navigation.registerReveal({
        id: openedShell.id,
        uri: note,
        active: () => true,
        async reveal(target) {
          received.push({
            ...(target.at === undefined ? {} : { at: target.at }),
            ...(target.to === undefined ? {} : { to: target.to }),
          });
          return true;
        },
      });
      t.after(unregister);
    },
  );

  await tick();
  assert.deepEqual(
    received,
    [],
    "topLine: 0 must skip center reveal (falsy 0 must not look absent)",
  );
});

test("registerEditor relays a native search selection while resolving its custom panel", async (t) => {
  const panels: PanelShell[] = [];
  const navigation = host.navigation.createNavigation(() => panels);
  let openedShell: PanelShell | undefined;
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
      navigation,
    },
    (shell) => {
      openedShell = shell;
      panels.push(shell);
    },
  );
  t.after(stop);

  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
  };
  const lines = ["Heading", "Search result token", "Tail"];
  const document = createFakeDoc(note, lines);
  const panel = createFakeWebviewPanel();
  const start = lines[1]!.indexOf("result");
  const selection = new Range(
    new Position(1, start),
    new Position(1, start + "result token".length),
  );
  vscode.window.activeTextEditor = {
    document,
    selection,
    viewColumn: 1,
  };

  provider.resolveCustomTextEditor(document, panel);
  assert.ok(openedShell);
  const received: { at?: number; to?: number }[] = [];
  const unregister = navigation.registerReveal({
    id: openedShell.id,
    uri: note,
    active: () => true,
    async reveal(target) {
      received.push({
        ...(target.at === undefined ? {} : { at: target.at }),
        ...(target.to === undefined ? {} : { to: target.to }),
      });
      return true;
    },
  });
  t.after(unregister);

  await tick();
  const source = lines.join("\n");
  const at = source.indexOf("result token");
  assert.deepEqual(received, [{ at, to: at + "result token".length }]);
});

test("CustomTextEditorNavigation tracks selection, fires onDidChangeSelection, and round-trips viewState", async (t) => {
  const panels: PanelShell[] = [];
  const navigation = host.navigation.createNavigation(() => panels);
  let openedShell: PanelShell | undefined;
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
      navigation,
    },
    (shell) => {
      openedShell = shell;
      panels.push(shell);
    },
  );
  t.after(stop);

  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
    resolveCustomTextEditorNavigation(
      doc: unknown,
      panel: unknown,
    ): {
      readonly selection: Selection | undefined;
      onDidChangeSelection(listener: (sel: Selection | undefined) => void): {
        dispose(): void;
      };
      captureViewState(): Promise<unknown>;
      restoreViewState(state: unknown): Promise<void>;
    };
  };

  const lines = ["Alpha line", "Second line target"];
  const doc = createFakeDoc(note, lines);
  const fakePanel = createFakeWebviewPanel();
  const navController = provider.resolveCustomTextEditorNavigation(
    doc,
    fakePanel,
  );
  provider.resolveCustomTextEditor(doc, fakePanel);
  assert.ok(openedShell);

  const events: (Selection | undefined)[] = [];
  const sub = navController.onDidChangeSelection((sel) => events.push(sel));
  t.after(() => sub.dispose());

  const lfText = lines.join("\n");
  const anchorEditor = lfText.indexOf("Second");
  const headEditor = anchorEditor + "Second".length;
  openedShell.reportSelection?.({ anchor: anchorEditor, head: headEditor });
  // Duplicate report does not fire twice
  openedShell.reportSelection?.({ anchor: anchorEditor, head: headEditor });

  assert.equal(events.length, 1);
  assert.deepEqual(navController.selection?.start, new Position(1, 0));
  assert.deepEqual(navController.selection?.end, new Position(1, 6));

  const storedState: unknown = {
    scrollTop: 120,
    anchor: anchorEditor,
    head: headEditor,
  };
  let restoredState: unknown;
  openedShell.bindViewState?.({
    capture: async () => storedState,
    restore: async (state) => {
      restoredState = state;
    },
  });

  const captured = await navController.captureViewState();
  assert.deepEqual(captured, storedState);
  await navController.restoreViewState({ scrollTop: 240 });
  assert.deepEqual(restoredState, { scrollTop: 240 });
});

test("moveCustomTextEditor rebinds existing WebviewPanel to newDocument without disposing panel and restores viewState", async (t) => {
  const openedShells: PanelShell[] = [];
  const navigation = host.navigation.createNavigation(() => openedShells);
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
      navigation,
    },
    (shell) => {
      openedShells.push(shell);
    },
  );
  t.after(stop);

  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
    resolveCustomTextEditorNavigation(
      doc: unknown,
      panel: unknown,
    ): {
      readonly selection: Selection | undefined;
      revealRange(
        range: Range,
        options?: { selection?: Range; preserveFocus?: boolean },
      ): Promise<void>;
    };
    moveCustomTextEditor(newDocument: unknown, panel: unknown): Promise<void>;
  };

  const oldDoc = createFakeDoc(note, ["Old header", "Target line"]);
  const fakePanel = createFakeWebviewPanel();
  const navController = provider.resolveCustomTextEditorNavigation(
    oldDoc,
    fakePanel,
  );
  provider.resolveCustomTextEditor(oldDoc, fakePanel);
  assert.equal(openedShells.length, 1);
  const firstShell = openedShells[0]!;

  let firstShellDisposed = 0;
  firstShell.onDispose(() => {
    firstShellDisposed++;
  });
  firstShell.bindViewState?.({
    capture: async () => ({ savedFrom: note, scrollTop: 88 }),
    restore: async () => {},
  });

  const renamedUri = "file:///vault/Renamed.md";
  const newDoc = createFakeDoc(renamedUri, [
    "Renamed header line",
    "Moved target phrase here",
  ]);
  await provider.moveCustomTextEditor(newDoc, fakePanel);

  assert.equal(
    fakePanel.disposed,
    false,
    "underlying WebviewPanel stays alive",
  );
  assert.equal(firstShellDisposed, 1, "old PanelShell binding is cleaned up");
  assert.equal(openedShells.length, 2);
  const secondShell = openedShells[1]!;
  assert.equal(secondShell.id, firstShell.id);
  assert.equal(secondShell.document.uri, renamedUri);

  let restoredOnNewShell: unknown;
  secondShell.bindViewState?.({
    capture: async () => undefined,
    restore: async (state) => {
      restoredOnNewShell = state;
    },
  });
  await tick();
  assert.deepEqual(restoredOnNewShell, { savedFrom: note, scrollTop: 88 });

  // Navigation controller now uses newDocument coordinates
  const delivered: { at?: number; to?: number }[] = [];
  const unregister = navigation.registerReveal({
    id: secondShell.id,
    uri: renamedUri,
    active: () => true,
    async reveal(target) {
      delivered.push({
        ...(target.at !== undefined ? { at: target.at } : {}),
        ...(target.to !== undefined ? { to: target.to } : {}),
      });
      return true;
    },
  });
  t.after(unregister);

  const col = "Moved ".length;
  const selRange = new Range(
    new Position(1, col),
    new Position(1, col + "target phrase".length),
  );
  await navController.revealRange(selRange, { selection: selRange });
  const newLf = ["Renamed header line", "Moved target phrase here"].join("\n");
  const expectedAt = newLf.indexOf("target phrase");
  assert.deepEqual(delivered, [
    {
      at: expectedAt,
      to: expectedAt + "target phrase".length,
    },
  ]);
});

test("moveCustomTextEditor aborts if cancelled during viewState capture and disconnects the old shell transport on move", async (t) => {
  const { createPanel } = await import("../../../src/plugins/editor/panel");
  const { fakeHost, fakeDocument } = await import("../../support/vscode-fake");
  const openedShells: PanelShell[] = [];
  let holdCleanup = () => {};
  const cleanupGate = new Promise<void>((resolve) => {
    holdCleanup = resolve;
  });
  t.after(() => holdCleanup());

  const fake = fakeHost();
  const documents = {
    session: (doc: PanelShell["document"]) => ({
      text: doc.getText(),
      version: 1,
      attach: () => () => {},
      flush: async () => {},
    }),
    release() {},
  };
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri; getText(): string }) =>
          fakeDocument({
            id: doc.uri.toString(),
            uri: doc.uri.toString(),
            getText: () => doc.getText(),
          }),
      } as never,
    },
    (shell) => {
      openedShells.push(shell);
      createPanel(shell, documents as never, fake, {
        onClose() {},
        onState() {},
        configure(context) {
          context.effect(() => async () => {
            await cleanupGate;
          });
        },
      });
    },
  );
  t.after(stop);

  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
    moveCustomTextEditor(
      newDocument: unknown,
      panel: unknown,
      token?: { isCancellationRequested: boolean },
    ): Promise<void>;
  };

  const oldDoc = createFakeDoc(note, ["Old header"]);
  const fakePanel = createFakeWebviewPanel();
  provider.resolveCustomTextEditor(oldDoc, fakePanel);
  assert.equal(openedShells.length, 1);
  const firstShell = openedShells[0]!;

  let firstShellDisposed = 0;
  firstShell.onDispose(() => {
    firstShellDisposed++;
  });
  const token = { isCancellationRequested: false };
  firstShell.bindViewState?.({
    capture: async () => {
      token.isCancellationRequested = true;
      return { scrollTop: 50 };
    },
    restore: async () => {},
  });

  const renamedUri = "file:///vault/Renamed.md";
  const newDoc = createFakeDoc(renamedUri, ["New header"]);
  await provider.moveCustomTextEditor(newDoc, fakePanel, token);

  assert.equal(
    firstShellDisposed,
    0,
    "cancelled move during capture must not dispose old shell",
  );
  assert.equal(
    openedShells.length,
    1,
    "cancelled move during capture must not open a new shell",
  );

  // Now allow the move to complete while the first panel's async cleanup is still in flight.
  firstShell.bindViewState?.({
    capture: async () => ({ scrollTop: 50 }),
    restore: async () => {},
  });
  await provider.moveCustomTextEditor(newDoc, fakePanel);
  assert.equal(firstShellDisposed, 1);
  assert.equal(openedShells.length, 2);

  fakePanel.posted.length = 0;
  fakePanel.receive({
    kind: "request",
    id: 1,
    channel: "editor",
    method: "ready",
    params: {},
  });
  await tick();
  await tick();

  const errors = fakePanel.posted.filter(
    (msg) => (msg as { kind?: string }).kind === "error",
  );
  assert.deepEqual(
    errors,
    [],
    "dying old shell endpoint must not answer webview ready request with an error",
  );
  const responses = fakePanel.posted.filter(
    (msg) => (msg as { kind?: string }).kind === "response",
  );
  assert.equal(responses.length, 1);
  holdCleanup();
});

test("reclaim skips missing Markdown paths (leaves built-in Text Editor)", async (t) => {
  // Product lock 2026-11-04: opening a missing .md (e.g. code test.md) may use
  // the built-in Text Editor dirty buffer until Save. Do not openWith VSCodian,
  // untitled bridge, or FileNotFound UI from VSCodian.
  const missing = `file:///vault/missing-open/test.md`;
  note = missing;
  host.markdownAbsent.setMarkdownAbsentOnDiskForTests((uri) => uri === missing);
  t.after(() =>
    host.markdownAbsent.setMarkdownAbsentOnDiskForTests(() => false),
  );

  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());

  const tab = cursorTab(missing);
  tab.input = new TabInputText(Uri.parse(missing));
  tab.isDirty = true;
  tab.isPreview = true;
  documents[0]!.isDirty = true;

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();

  assert.equal(
    commands.some((entry) => entry[0] === "vscode.openWith"),
    false,
    "missing path must not openWith VSCodian (or any view)",
  );
  assert.equal(
    commands.some(
      (entry) => entry[0] === "workbench.action.revertAndCloseActiveEditor",
    ),
    false,
    "must not discard the built-in dirty Text Editor buffer",
  );
  assert.equal(
    group.tabs.includes(tab),
    true,
    "built-in Text Editor tab for missing path must remain",
  );
  assert.ok(
    group.activeTab?.input instanceof TabInputText,
    "active editor stays the built-in Text Editor",
  );
});

test("a missing note opened in VSCodian directly goes back to the built-in Text Editor", async (t) => {
  // With *.md associated to VSCodian, VS Code resolves VSCodian's editor even for
  // a path that does not exist yet; the 2026-11-04 lock keeps it as text.
  const missing = `file:///vault/missing-open/direct.md`;
  host.markdownAbsent.setMarkdownAbsentOnDiskForTests((uri) => uri === missing);
  t.after(() =>
    host.markdownAbsent.setMarkdownAbsentOnDiskForTests(() => false),
  );
  const extension = {
    id: "vscodian.markdown",
    extensionUri: Uri.parse("file:///ext"),
    packageJSON: { name: "vscodian", enabledApiProposals: [] as string[] },
  };
  const opened: PanelShell[] = [];
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extension,
      extensionUri: extension.extensionUri as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
    },
    (shell) => opened.push(shell),
  );
  t.after(stop);
  const provider = registeredProviders.at(-1)?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
  };
  const panel = createFakeWebviewPanel();
  provider.resolveCustomTextEditor(createFakeDoc(missing, [""]), panel);
  await tick();

  assert.equal(opened.length, 0, "no VSCodian panel for a missing note");
  const openWith = commands.find((entry) => entry[0] === "vscode.openWith");
  assert.equal(String(openWith?.[1]), missing);
  assert.equal(openWith?.[2], "default");
  assert.equal(panel.disposed, true);
});

test("reclaim still openWith VSCodian for an existing Markdown path", async (t) => {
  const existing = `file:///vault/missing-open/Welcome.md`;
  note = existing;
  // Present on disk (default beforeEach forces false; keep explicit).
  host.markdownAbsent.setMarkdownAbsentOnDiskForTests(() => false);
  t.after(() =>
    host.markdownAbsent.setMarkdownAbsentOnDiskForTests(() => false),
  );

  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());

  const tab = cursorTab(existing);
  tab.input = new TabInputText(Uri.parse(existing));
  tab.isDirty = false;
  tab.isPreview = true;
  documents[0]!.isDirty = false;

  tabsChanged.fire({ opened: [tab], changed: [], closed: [] });
  await tick();

  assert.ok(
    commands.some(
      (entry) =>
        entry[0] === "vscode.openWith" &&
        entry[1] === existing &&
        entry[2] === viewType,
    ),
    "existing Markdown path must openWith VSCodian",
  );
});

test("after Save makes a missing path exist, a later open reclaims to VSCodian", async (t) => {
  // Product path: skip while absent; once the file exists, a later none→text
  // open (close/reopen after Save) must openWith VSCodian.
  const pathUri = `file:///vault/missing-open/save-then-reclaim.md`;
  note = pathUri;
  let absent = true;
  host.markdownAbsent.setMarkdownAbsentOnDiskForTests(
    (uri) => uri === pathUri && absent,
  );
  t.after(() =>
    host.markdownAbsent.setMarkdownAbsentOnDiskForTests(() => false),
  );

  const stop = host.reclaim.registerReclaim();
  t.after(() => stop.dispose());

  const first = cursorTab(pathUri);
  first.input = new TabInputText(Uri.parse(pathUri));
  first.isDirty = true;
  first.isPreview = true;
  documents[0]!.isDirty = true;
  tabsChanged.fire({ opened: [first], changed: [], closed: [] });
  await tick();
  assert.equal(
    commands.some((entry) => entry[0] === "vscode.openWith"),
    false,
    "absent path must not openWith before Save",
  );

  // Save creates the file; close the dirty Text Editor and reopen clean.
  absent = false;
  group.tabs = group.tabs.filter((candidate) => candidate !== first);
  if (group.activeTab === first) {
    group.activeTab = group.tabs[0];
  }
  tabsChanged.fire({ opened: [], changed: [], closed: [first] });
  await tick();

  const second = cursorTab(pathUri);
  second.input = new TabInputText(Uri.parse(pathUri));
  second.isDirty = false;
  second.isPreview = true;
  documents[0]!.isDirty = false;
  tabsChanged.fire({ opened: [second], changed: [], closed: [] });
  await tick();

  assert.ok(
    commands.some(
      (entry) =>
        entry[0] === "vscode.openWith" &&
        entry[1] === pathUri &&
        entry[2] === viewType,
    ),
    "after Save, a later open of the now-existing path must openWith VSCodian",
  );
});

test("an editor panel runs its scripts by nonce only, never by the webview's source", (t) => {
  let openedShell: PanelShell | undefined;
  const stop = host.editorPanels.registerEditor(
    MARKDOWN_EDITOR,
    {
      extensionUri: Uri.parse("file:///ext") as unknown as NativeUri,
      documents: {
        wrap: (doc: { uri: Uri }) =>
          ({ uri: doc.uri.toString() }) as unknown as PanelShell["document"],
      } as never,
    },
    (shell) => {
      openedShell = shell;
    },
  );
  t.after(stop);
  const provider = registeredProviders[0]?.provider as {
    resolveCustomTextEditor(doc: unknown, panel: unknown): void;
  };
  const document = { uri: Uri.parse(note), isDirty: false, version: 1 };
  provider.resolveCustomTextEditor(document, createFakeWebviewPanel());
  assert.ok(openedShell);
  assert.match(
    webviewHTML(openedShell),
    /script-src 'nonce-[^']+' 'wasm-unsafe-eval';/,
  );
});
