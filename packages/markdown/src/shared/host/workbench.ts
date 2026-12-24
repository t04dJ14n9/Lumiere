import type { Disposer } from "@workshop/core";

/** VS Code commands: registering ours and running anyone's. */
export interface HostCommands {
  register(id: string, run: (...args: unknown[]) => unknown): Disposer;
  execute(id: string, ...args: unknown[]): Promise<unknown>;
}

export interface Clipboard {
  read(): Promise<string>;
  write(text: string): Promise<void>;
}

export interface PickItem<T> {
  label: string;
  description?: string;
  detail?: string;
  /** Rows with the same group sit under one separator, in the order given. */
  group?: string;
  /** The row selected when the pick opens, in place of the first. */
  active?: boolean;
  value: T;
}

/** Messages and prompts. */
export interface Dialogs {
  error(message: string): void;
  inform(message: string): void;
  /** A status bar message, shown until the returned function is called. */
  statusMessage(message: string): () => void;
  /**
   * Ask with buttons; resolves to the chosen button, or undefined. VS Code
   * adds its own Cancel, so callers never pass one: Cancel and dismissing
   * both resolve to undefined. The first button has the focus; `detail` is
   * the text under the message.
   */
  ask(
    message: string,
    actions: readonly string[],
    detail?: string,
  ): Promise<string | undefined>;
  /**
   * Run `task` behind a notification with a Cancel button. The task reports
   * where it is and asks whether Cancel was pressed; it decides when it can
   * still stop.
   */
  progress<T>(
    title: string,
    task: (
      report: (message: string) => void,
      isCancelled: () => boolean,
    ) => Promise<T>,
  ): Promise<T>;
  /** A quick pick whose items are recomputed as the user types. */
  pick<T>(options: {
    placeholder: string;
    items(query: string): readonly PickItem<T>[];
  }): Promise<{ item?: PickItem<T>; query: string } | undefined>;
  /**
   * A checklist with every row ticked, for the reader to untick some.
   * Resolves to the ticked rows' values in the order given (an empty list when
   * none is ticked), or undefined when dismissed.
   */
  pickMany<T>(options: {
    placeholder: string;
    items: readonly PickItem<T>[];
  }): Promise<T[] | undefined>;
  /** A text prompt with the text preselected; undefined when dismissed. */
  input(options: {
    prompt: string;
    value: string;
    validate(value: string): string | undefined;
  }): Promise<string | undefined>;
}

/** A node in a native tree view, free of VS Code types. */
export interface TreeNode {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  /** A codicon name, such as `file` or `link`. */
  icon?: string;
  /** Shows the file's icon and allows dragging the file. */
  resourceUri?: string;
  /** Undefined for a leaf; otherwise whether it starts expanded. */
  expanded?: boolean;
  /** Runs when the node is clicked. */
  command?: { id: string; args?: unknown[] };
}

export interface TreeSource {
  roots(): TreeNode[] | Promise<TreeNode[]>;
  children(node: TreeNode): TreeNode[] | Promise<TreeNode[]>;
  /** Needed to reveal a node below the roots. */
  parent?(node: TreeNode): TreeNode | undefined;
  /**
   * Makes rows draggable within the tree: `dragged` was dropped on `target`,
   * or below the last row when `target` is undefined.
   */
  drop?(dragged: TreeNode, target: TreeNode | undefined): Promise<void>;
}

export interface TreeHandle {
  refresh(): void;
  /** Text shown above the tree, such as "No note is open"; undefined removes it. */
  setMessage(message: string | undefined): void;
  /** Reveal without taking focus; expansion commands can also preserve selection. */
  reveal(
    node: TreeNode,
    options?: { select?: boolean; focus?: boolean; expand?: boolean | number },
  ): Promise<void>;
  /** Open this node in the tree UI without a full data rebuild. */
  expand(node: TreeNode): Promise<void>;
  /** Close every expandable node. */
  collapseAll(): Promise<void>;
  /**
   * Whether a row left open stays open across the next `refresh()`: VS Code
   * keeps a row's expansion by its TreeItem id. False once the rows have left
   * the tree for another source's (src/outline/hub.ts).
   */
  readonly keepsExpansion: boolean;
  readonly visible: boolean;
  onVisibilityChanged(listener: (visible: boolean) => void): Disposer;
  dispose(): void;
}

/** A tree view of its own, not a tab of the shared Outline. */
export interface TreeViewHandle extends TreeHandle {
  /** Hear the reader open or close a row. */
  onExpansionChanged(
    listener: (node: TreeNode, isExpanded: boolean) => void,
  ): Disposer;
  /** The first selected row. */
  readonly selected: TreeNode | undefined;
}

export interface StatusHandle {
  show(text: string, tooltip?: string, command?: string): void;
  hide(): void;
  dispose(): void;
}

/** A webview panel that is not tied to a text document. */
export interface VSCodianPanel {
  reveal(): void;
  setTitle(title: string): void;
  readonly visible: boolean;
  onDidChangeVisibility(listener: (visible: boolean) => void): Disposer;
  onDispose(listener: () => void): Disposer;
  dispose(): void;
  readonly webview: VSCodianWebview;
}

/** The page inside a webview panel or webview view. */
export interface VSCodianWebview {
  readonly cspSource: string;
  asset(relative: string): string;
  setHTML(html: string): void;
  post(message: unknown): void;
  onMessage(listener: (message: unknown) => void): Disposer;
}

/**
 * A webview in a sidebar view. Its context is not retained: VS Code destroys
 * the page while the view is hidden and loads the same HTML again when it is
 * shown, so the new page starts with nothing the host sent the old one.
 */
export interface VSCodianWebviewView {
  readonly visible: boolean;
  onDidChangeVisibility(listener: (visible: boolean) => void): Disposer;
  /**
   * A fresh page has spoken: fires with its first message, before that
   * message reaches `webview.onMessage` listeners, so a consumer can forget
   * what it sent the old page and answer with its full state. The host cannot
   * see a page load, only its messages, so a page must message first. It may
   * fire for a page that was not new (a page kept while hidden, or HTML set
   * again unchanged). It misses only a page reloaded while it stays visible,
   * which only Developer: Reload Webview does.
   */
  onPageReady(listener: () => void): Disposer;
  /** The view was closed; a later resolve brings a new view object. */
  onDispose(listener: () => void): Disposer;
  readonly webview: VSCodianWebview;
}

export interface WebviewViewHandlers {
  /**
   * The view is being shown and needs its HTML. Runs once per view object,
   * and again with a new object after the old one is disposed.
   */
  resolve(view: VSCodianWebviewView): void;
}

/** Native views: trees, status bar entries, webview panels and webview views. */
export interface WorkbenchViews {
  tree(
    viewId: string,
    source: TreeSource,
    options?: {
      showCollapseAll?: boolean;
      /** Publish the ready key for a deferred view's welcome text and title actions. */
      publishReady?: boolean;
    },
  ): TreeViewHandle;
  /**
   * A status bar entry. Priority is higher toward the outer edge of its side.
   * Defaults to the right; pass `{ alignment: "left" }` for a prominent left entry.
   */
  status(
    id: string,
    priority: number,
    options?: { alignment?: "left" | "right" },
  ): StatusHandle;
  /**
   * A document-independent webview panel. One panel per view type; a second
   * call reveals the existing one.
   */
  panel(viewType: string, title: string): VSCodianPanel;
  /**
   * Provide the webview view contributed as `viewId` (manifest `type:
   * "webview"`). Registering loads nothing: `handlers.resolve` runs only once
   * VS Code shows the view. The disposer stops providing it.
   */
  webviewView(viewId: string, handlers: WebviewViewHandlers): Disposer;
}

/** Which note or PDF is in front, in this editor or a text editor. */
export interface ActiveEditor {
  /** The note in the active tab. */
  note(): string | undefined;
  /** The PDF in the active tab, in VSCodian PDF's viewer or any other editor. */
  pdf(): string | undefined;
  /** The active editor group. */
  column(): number;
  /**
   * The editor group, other than the active one, that shows `uri`, else one
   * with a tab of it.
   */
  otherColumnOf(uri: string): number | undefined;
  /** Fires when the tabs change: the note or PDF in front may differ. */
  onNoteChanged(listener: () => void): Disposer;
  /** The text and selection of a note open in a text editor. */
  textEditor(uri: string): { text: string; selection: string } | undefined;
  onTextSelectionChanged(listener: () => void): Disposer;
  /**
   * After Toggle Text Editor's `openWith`, close the leave-behind tab of the
   * other view for this URI in the active group (BH-011). Dirty tabs stay.
   * `keep` is the view that should remain: host text or VSCodian.
   */
  closeSiblingTabs(uri: string, keep: "text" | "vscodian"): Promise<void>;
  /** The view type of the custom editor in the active tab, if one is there. */
  customEditorViewType(): string | undefined;
}
