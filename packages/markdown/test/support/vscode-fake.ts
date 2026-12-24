import type { Configuration } from "../../src/shared/configuration";
import type { DiffViews, GitAccess } from "../../src/shared/git";
import type {
  HostDocument,
  HostServices,
  IdeContextTemp,
  PanelShell,
} from "../../src/shared/host";
import type { WorkspaceFiles } from "../../src/shared/workspace-files";
import type { WorkerLauncher } from "../../src/shared/workers";

/** Members to replace, per host service. */
export type HostOverrides = {
  [K in keyof HostServices]?: Partial<HostServices[K]>;
};

const none = () => () => {};

/**
 * Every host service with harmless defaults (no files, no git, nothing
 * open), each replaced member by member from `overrides`. Tests may also
 * assign members afterwards: each service is its own mutable object.
 */
export function fakeHost(overrides: HostOverrides = {}): HostServices {
  const defaults = defaultHost();
  const host = {} as Record<string, unknown>;
  for (const [name, service] of Object.entries(defaults)) {
    host[name] = {
      ...service,
      ...(overrides[name as keyof HostServices] ?? {}),
    };
  }
  return host as unknown as HostServices;
}

/** Merge several override sets; later members win. */
export function mergeOverrides(...sets: HostOverrides[]): HostOverrides {
  const merged: Record<string, Record<string, unknown>> = {};
  for (const set of sets) {
    for (const [name, members] of Object.entries(set)) {
      merged[name] = { ...merged[name], ...(members as object) };
    }
  }
  return merged as HostOverrides;
}

function defaultHost(): HostServices {
  return {
    hostDocuments: {
      fingerprint: (text) => text,
      apply: async () => false,
      applyAll: async () => false,
      onChange: none,
      onSave: none,
      onWillSave: none,
      open: async (uri) => fakeDocument({ id: uri, uri }),
      rename: async () => {},
      text: () => undefined,
      onWillRename: none,
      onWillDelete: none,
      registerCompletions: none,
    },
    hostCommands: { register: none, execute: async () => undefined },
    clipboard: { read: async () => "", write: async () => {} },
    dialogs: {
      error() {},
      inform() {},
      statusMessage: () => () => {},
      ask: async () => undefined,
      progress: async (_title, task) =>
        task(
          () => {},
          () => false,
        ),
      pick: async () => undefined,
      pickMany: async () => undefined,
      input: async () => undefined,
    },
    views: {
      tree: () => ({
        refresh() {},
        setMessage() {},
        async reveal() {},
        async expand() {},
        async collapseAll() {},
        keepsExpansion: true,
        onExpansionChanged: none,
        selected: undefined,
        visible: true,
        onVisibilityChanged: none,
        dispose() {},
      }),
      status: () => ({ show() {}, hide() {}, dispose() {} }),
      panel: () => {
        throw new Error("No webview panels in this fake host");
      },
      // Registering is free and VS Code shows nothing here, so no view resolves.
      webviewView: none,
    },
    activeEditor: {
      note: () => undefined,
      pdf: () => undefined,
      onNoteChanged: none,
      textEditor: () => undefined,
      onTextSelectionChanged: none,
      closeSiblingTabs: async () => {},
      column: () => 1,
      otherColumnOf: () => undefined,
      customEditorViewType: () => undefined,
    },
    settings: {
      get: (_key, fallback) => fallback,
      forNote: () => ({ preset: "minimal", mode: "source" }),
      onChange: none,
      effective: fakeConfiguration(),
      access: {
        inspect: () => ({ value: undefined, target: "user" }),
        update: async () => "user",
        contributed: () => [],
        searchFilter: "@ext:test.vscodian",
        openUi: async () => {},
      },
      editorAssociations: { read: () => undefined, write: async () => {} },
    },
    workspace: {
      folders: () => [],
      onDidChangeFolders: none,
      isTrusted: () => true,
      onDidGrantTrust: none,
      read: async () => new Uint8Array(),
      stat: async () => ({ mtime: 0, symbolicLink: false }),
      realContains: async () => true,
      isWritable: async () => true,
      watch: none,
      files: unavailableFiles(),
      revealTextEditor: async () => {},
    },
    storage: { get: (_key, fallback) => fallback, update: async () => {} },
    extensions: { isInstalled: () => false, workers: noWorkers() },
    navigation: {
      begin: () => ({
        requestId: 0,
        token: { cancelled: false, onCancel: none, cancel() {} },
      }),
      registerReveal: none,
      registerNativeLinks: none,
      scheme: "vscode",
      external: async () => false,
      confirm: async () => false,
      resolve: async () => undefined,
      open: async () => {},
    },
    customEditors: {
      register: none,
      registerExplorerAttachmentReclaim: none,
    },
    agentHost: {
      appName: "Visual Studio Code",
      environment: async () => ({
        target: "auto",
        agentExtensions: new Set(),
        commands: new Set(),
        hasChatParticipant: false,
        chatDisabled: false,
      }),
      writeScratchFile: async (name) => `file:///tmp/${name}`,
      ideContextHost: () => ({
        listTabs: () => ({ visible: [], open: [] }),
        getDiagnostics: () => [],
      }),
      // No shared folder: publishing a packet fails.
      ideContextTemp: {
        fs: {} as IdeContextTemp["fs"],
        dir: "/fake/ide-context",
        fileUri: (path) => `file://${path}`,
      },
    },
    git: noGit(),
    diffViews: noDiffViews(),
  };
}

/** Settings with no values: every read gets its fallback. */
export function fakeConfiguration(): Configuration {
  return {
    get: (_key, fallback) => fallback,
    inspect: () => undefined,
    register: none,
    prepare: async () => {},
    invalidate() {},
    onDidChange: none,
  };
}

function unavailableFiles(): WorkspaceFiles {
  const unavailable = async (): Promise<never> => {
    throw new Error("No workspace files in this fake host");
  };
  return {
    authorize: async () => {},
    readText: async () => undefined,
    writeText: unavailable,
    createText: unavailable,
    writeBytes: unavailable,
    createBytes: unavailable,
    list: async () => undefined,
    mkdir: unavailable,
    copy: unavailable,
    move: unavailable,
    remove: unavailable,
    isSymbolicLink: async () => false,
    pickFile: async () => undefined,
  };
}

/** Starting a worker fails, as when its build is missing. */
function noWorkers(): WorkerLauncher {
  return {
    start: () => {
      throw new Error("No workers in this fake host");
    },
  };
}

function noGit(): GitAccess {
  return {
    blameLine: async () => ({ status: "unavailable", repoGeneration: 0 }),
    identity: async () => undefined,
    repoGeneration: () => 0,
    baseline: async () => ({ status: "unavailable" }),
    onDidChange: none,
    toGitUri: () => undefined,
    // Where there is no Git extension: every URI is its own source. Tests
    // that hand over git: URIs pass VS Code's parser (src/host/git-source.ts),
    // and those that follow links on disk its realContains: this file is also
    // bundled for the browser harness, which has no Node.
    sourceOf: (uri) => ({ source: uri }),
  };
}

function noDiffViews(): DiffViews {
  return {
    onDidOpenDiff: none,
    openNative: async () => {},
    show: () => {
      throw new Error("No diff views in this fake host");
    },
  } as unknown as DiffViews;
}

export function fakeDocument(
  overrides: Partial<HostDocument> = {},
): HostDocument {
  return {
    id: "fixture",
    uri: "file:///fixture/Note.md",
    version: 1,
    isDirty: true,
    isUntitled: false,
    tabs: 0,
    eol: "\n",
    getText: () => "note",
    save: async () => true,
    ...overrides,
  };
}

/** The members of a panel shell that most tests leave alone. */
export const quietShell: Pick<
  PanelShell,
  | "pdfEngine"
  | "preload"
  | "preloadWithFrontmatter"
  | "reportSelection"
  | "bindViewState"
> = {
  pdfEngine: "asset:webview/embedpdf.wasm",
  preload: [],
  preloadWithFrontmatter: [],
  reportSelection() {},
  bindViewState: () => () => {},
};

/** `host` with some members replaced, per service; `host` itself is unchanged. */
export function withHost(
  host: HostServices,
  overrides: HostOverrides,
): HostServices {
  const next = { ...host } as Record<string, unknown>;
  for (const [name, members] of Object.entries(overrides)) {
    next[name] = {
      ...(host[name as keyof HostServices] as object),
      ...members,
    };
  }
  return next as unknown as HostServices;
}
