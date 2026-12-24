import { metadata } from "../../../src/markdown/metadata";
import type { Vault, Vaults } from "../../../src/plugins/vault/api";
import { MemoryVaultIndex } from "../../../src/plugins/vault/memory-index";
import type {
  ActiveEditor,
  Dialogs,
  HostDocuments,
  HostServices,
  TreeNode,
  TreeSource,
  WebviewViewHandlers,
  WorkbenchViews,
} from "../../../src/shared/host";
import {
  attachWebviewView,
  type BareWebviewView,
} from "../../../src/shared/host/webview-page";
import { fakeHost } from "../../support/vscode-fake";

export const ROOT = "memory:///vault";
export const uriOf = (path: string) => `${ROOT}/${encodeURI(path)}`;

/**
 * A Vaults service over one in-memory index built from note texts, at `root`
 * (a `file:` URI where the real disk is wanted too).
 */
export function memoryVaults(notes: Record<string, string>, root = ROOT) {
  const index = new MemoryVaultIndex({
    root,
    folderNote: "",
    linkFormat: "shortest",
  });
  const texts = new Map(Object.entries(notes));
  index.replaceFiles(
    Object.keys(notes).map((path) => ({
      uri: `${root}/${encodeURI(path)}`,
      path,
      mtime: 1,
      size: 1,
    })),
  );
  for (const [path, text] of texts) {
    index.setMetadata(path, metadata(text));
  }
  const vault: Vault = {
    index,
    settled: async () => {},
    listed: async () => {},
    pathOf: (uri) =>
      uri.startsWith(`${root}/`)
        ? decodeURI(uri.slice(root.length + 1))
        : undefined,
  };
  const opened: { uri: string; offset?: number; fragment?: string }[] = [];
  const vaults: Vaults = {
    forDocument: async () => vault,
    forWorkspace: async () => vault,
    locate: async (uri) => {
      const path = vault.pathOf(uri);
      return path === undefined ? undefined : { vault, path };
    },
    text: async (uri) => texts.get(vault.pathOf(uri) ?? "") ?? "",
    open: async (uri, options) => {
      opened.push({
        uri,
        ...(options?.offset === undefined ? {} : { offset: options.offset }),
        ...(options?.fragment === undefined
          ? {}
          : { fragment: options.fragment }),
      });
    },
    all: () => [vault],
    hasRootMarker: async () => true,
    rootOf: async () => root,
  };
  return { vaults, index, texts, opened };
}

/**
 * Views, prompts, commands and the active note, recording what plugins
 * create. `host` holds them as overrides for `fakeHost`.
 */
export function fakeViews(
  settings: Record<string, unknown> = {},
  { viewsVisible = true } = {},
) {
  const trees = new Map<
    string,
    // What setMessage and show/hide last set; undefined means none is shown.
    {
      source: TreeSource;
      message: string | undefined;
      disposed: boolean;
      visible: boolean;
      /** The row the reader has selected. */
      selected?: TreeNode | undefined;
      /** The rows the plugin revealed, in order. */
      revealed?: TreeNode[];
      /** The reader opens or closes a row. */
      toggle?(node: TreeNode, isExpanded: boolean): void;
      /** Show or hide the view, as the reader expanding or collapsing it does. */
      show(visible: boolean): void;
    }
  >();
  const statuses = new Map<
    string,
    {
      text: string | undefined;
      tooltip: string | undefined;
      disposed: boolean;
    }
  >();
  const webviewViews = new Map<
    string,
    {
      handlers: WebviewViewHandlers;
      registered: boolean;
      detach: (() => void) | undefined;
    }
  >();
  const commands = new Map<string, (...args: unknown[]) => unknown>();
  const activeListeners = new Set<() => void>();
  let active: { uri?: string; pdf?: string } = {};
  let activeViewType: string | undefined;
  const prompts: string[] = [];
  let answer: string | undefined;
  let renameListener: Parameters<HostDocuments["onWillRename"]>[0] | undefined;
  const views: WorkbenchViews = {
    tree(id, source) {
      const listeners = new Set<(visible: boolean) => void>();
      const expansion = new Set<
        (node: TreeNode, isExpanded: boolean) => void
      >();
      const record = {
        source,
        selected: undefined as TreeNode | undefined,
        revealed: [] as TreeNode[],
        toggle(node: TreeNode, isExpanded: boolean) {
          expansion.forEach((listener) => listener(node, isExpanded));
        },
        message: undefined as string | undefined,
        disposed: false,
        visible: viewsVisible,
        show(visible: boolean) {
          record.visible = visible;
          listeners.forEach((listener) => listener(visible));
        },
      };
      trees.set(id, record);
      return {
        refresh() {},
        setMessage: (message) => (record.message = message),
        async reveal(node) {
          record.revealed.push(node);
        },
        async expand() {},
        async collapseAll() {},
        keepsExpansion: true,
        onExpansionChanged(listener) {
          expansion.add(listener);
          return () => {
            expansion.delete(listener);
          };
        },
        get visible() {
          return record.visible;
        },
        get selected() {
          return record.selected;
        },
        onVisibilityChanged: (listener) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        dispose: () => (record.disposed = true),
      };
    },
    status(id) {
      const record = {
        text: undefined as string | undefined,
        tooltip: undefined as string | undefined,
        disposed: false,
      };
      statuses.set(id, record);
      return {
        show: (text, tooltip) => {
          record.text = text;
          record.tooltip = tooltip;
        },
        hide: () => {
          record.text = undefined;
          record.tooltip = undefined;
        },
        dispose: () => (record.disposed = true),
      };
    },
    panel: () => ({
      reveal() {},
      setTitle() {},
      visible: true,
      onDidChangeVisibility: () => () => {},
      onDispose: () => () => {},
      dispose() {},
      webview: {
        cspSource: "csp://webview",
        asset: (relative) => relative,
        setHTML() {},
        post() {},
        onMessage: () => () => {},
      },
    }),
    webviewView(id, handlers) {
      const record = {
        handlers,
        registered: true,
        detach: undefined as (() => void) | undefined,
      };
      webviewViews.set(id, record);
      return () => {
        record.registered = false;
        record.detach?.();
      };
    },
  };
  const dialogs: Partial<Dialogs> = {
    pick: async () => undefined,
    input: async () => undefined,
    ask: async (message) => {
      prompts.push(message);
      return answer;
    },
  };
  const register = (id: string, run: (...args: unknown[]) => unknown) => {
    commands.set(id, run);
    return () => {
      commands.delete(id);
    };
  };
  const activeEditor: ActiveEditor = {
    note: () => active.uri,
    pdf: () => active.pdf,
    column: () => 1,
    otherColumnOf: () => undefined,
    onNoteChanged(listener) {
      activeListeners.add(listener);
      return () => {
        activeListeners.delete(listener);
      };
    },
    textEditor: () => undefined,
    onTextSelectionChanged: () => () => {},
    closeSiblingTabs: async () => {},
    customEditorViewType: () => activeViewType,
  };
  const host = fakeHost({
    views,
    dialogs,
    activeEditor,
    hostCommands: { register },
    hostDocuments: {
      text: () => undefined,
      onWillRename: (listener) => {
        renameListener = listener;
        return () => {
          renameListener = undefined;
        };
      },
    },
    settings: {
      get: (key, fallback) =>
        key in settings ? (settings[key] as never) : fallback,
    },
  });
  return {
    /** The fake host; replace a member on it to change what plugins see. */
    host,
    views: host.views,
    dialogs: host.dialogs,
    activeEditor: host.activeEditor,
    trees,
    statuses,
    webviewViews,
    commands,
    settings,
    prompts,
    answerWith(value: string | undefined) {
      answer = value;
    },
    rename(renames: { oldUri: string; newUri: string }[]) {
      return renameListener ? renameListener(renames) : Promise.resolve([]);
    },
    /** `viewType` is the active tab's custom editor; none is a text editor. */
    setActive(uri: string | undefined, viewType?: string) {
      active = uri === undefined ? {} : { uri };
      activeViewType = viewType;
      activeListeners.forEach((listener) => listener());
    },
    /** A PDF is in front, and no note; `viewType` is its custom editor. */
    setActivePdf(uri: string | undefined, viewType?: string) {
      active = uri === undefined ? {} : { pdf: uri };
      activeViewType = viewType;
      activeListeners.forEach((listener) => listener());
    },
    /** Show the webview view registered as `id`, as VS Code resolves it. */
    resolveWebviewView(id: string) {
      const record = webviewViews.get(id);
      if (!record?.registered) {
        throw new Error(`No provider for webview view ${id}`);
      }
      const page = fakeWebviewView();
      const attached = attachWebviewView(page.bare);
      record.detach = attached.detach;
      record.handlers.resolve(attached.view);
      return page;
    },
  };
}

/**
 * A shown webview view and its page: what the host set and posted, and
 * controls for what VS Code and the page do. A page destroyed while hidden
 * comes back on `show()` and speaks first with `send`.
 */
export function fakeWebviewView() {
  const page = {
    html: undefined as string | undefined,
    posted: [] as unknown[],
    visible: true,
    disposed: false,
  };
  const visibility = new Set<(visible: boolean) => void>();
  const messages = new Set<(message: unknown) => void>();
  const disposal = new Set<() => void>();
  const add =
    <T>(set: Set<T>) =>
    (listener: T) => {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    };
  const setVisible = (visible: boolean) => {
    page.visible = visible;
    visibility.forEach((listener) => listener(visible));
  };
  const bare: BareWebviewView = {
    get visible() {
      return page.visible;
    },
    onDidChangeVisibility: add(visibility),
    onDispose: add(disposal),
    webview: {
      cspSource: "csp://webview",
      asset: (relative) => relative,
      setHTML: (html) => {
        page.html = html;
      },
      post: (message) => {
        page.posted.push(message);
      },
      onMessage: add(messages),
    },
  };
  return {
    bare,
    page,
    hide: () => setVisible(false),
    show: () => setVisible(true),
    /** The page posts `message` to the host. */
    send(message: unknown) {
      messages.forEach((listener) => listener(message));
    },
    dispose() {
      page.disposed = true;
      disposal.forEach((listener) => listener());
    },
  };
}

/** The fake host whose views, prompts, commands and active note are `fake`'s. */
export function hostWith(fake: { host: HostServices }): HostServices {
  return fake.host;
}

/** Expand a tree fully into labels, for assertions. */
export async function render(
  source: TreeSource,
  depth = 3,
): Promise<unknown[]> {
  const expand = async (nodes: TreeNode[], level: number): Promise<unknown[]> =>
    Promise.all(
      nodes.map(async (node) => {
        const label = node.description
          ? `${node.label} (${node.description})`
          : node.label;
        if (node.expanded === undefined || level >= depth) {
          return label;
        }
        return [label, await expand(await source.children(node), level + 1)];
      }),
    );
  return expand(await source.roots(), 0);
}

export const wait = (ms = 10) =>
  new Promise((resolve) => setTimeout(resolve, ms));
