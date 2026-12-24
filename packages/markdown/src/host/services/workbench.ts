import * as vscode from "vscode";
import type { Disposer } from "@workshop/core";
import type {
  ActiveEditor,
  Clipboard,
  Dialogs,
  StatusHandle,
  TreeNode,
  TreeSource,
  WorkbenchViews,
} from "../../shared/host";
import { isMarkdownPath } from "../../shared/vault-path";
import { viewReadyContext } from "../../shared/view-context";
import { createVSCodianPanel } from "../panel-adapter";
import { createWebviewViews } from "../webview-view-adapter";
import { toDisposer } from "./documents";
import { pick, pickMany } from "./quick-pick";
import { closeToggleSiblingTabs } from "../toggle-sibling-tabs";

export function createClipboard(): Clipboard {
  return {
    read: async () => vscode.env.clipboard.readText(),
    write: async (text) => vscode.env.clipboard.writeText(text),
  };
}

export function createDialogs(): Dialogs {
  return {
    error(message) {
      void vscode.window.showErrorMessage(message);
    },
    inform(message) {
      void vscode.window.showInformationMessage(message);
    },
    statusMessage(message) {
      const item = vscode.window.setStatusBarMessage(message);
      return () => item.dispose();
    },
    ask: async (message, actions, detail) =>
      vscode.window.showInformationMessage(
        message,
        { modal: true, ...(detail !== undefined && { detail }) },
        ...actions,
      ),
    progress: async (title, task) =>
      vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title,
          cancellable: true,
        },
        (progress, token) =>
          task(
            (message) => progress.report({ message }),
            () => token.isCancellationRequested,
          ),
      ),
    pick,
    pickMany,
    input: async (options) =>
      vscode.window.showInputBox({
        prompt: options.prompt,
        value: options.value,
        validateInput: options.validate,
      }),
  };
}

export function createWorkbenchViews(extensionUri: vscode.Uri): WorkbenchViews {
  return {
    tree: createTree,
    status: createStatus,
    panel: createVSCodianPanel(extensionUri),
    webviewView: createWebviewViews(extensionUri),
  };
}

export function createActiveEditor(): ActiveEditor {
  return {
    note: activeNote,
    pdf: activePdf,
    column: () => vscode.window.tabGroups.activeTabGroup.viewColumn,
    otherColumnOf,
    onNoteChanged: (listener) => {
      const subscriptions = [
        vscode.window.tabGroups.onDidChangeTabs(() => listener()),
        vscode.window.tabGroups.onDidChangeTabGroups(() => listener()),
      ];
      return () => subscriptions.forEach((item) => item.dispose());
    },
    textEditor,
    onTextSelectionChanged: (listener) =>
      toDisposer(
        vscode.window.onDidChangeTextEditorSelection(() => listener()),
      ),
    closeSiblingTabs: closeToggleSiblingTabs,
    customEditorViewType: activeCustomEditorViewType,
  };
}

function activeCustomEditorViewType(): string | undefined {
  // Unit stubs resolve `vscode` to a forbidden placeholder without window APIs.
  const input = vscode.window?.tabGroups?.activeTabGroup?.activeTab?.input;
  if (
    typeof vscode.TabInputCustom === "function" &&
    input instanceof vscode.TabInputCustom
  ) {
    return input.viewType;
  }
  return undefined;
}

function otherColumnOf(uri: string): number | undefined {
  const { all, activeTabGroup } = vscode.window.tabGroups;
  const others = all.filter(
    (group) => group.viewColumn !== activeTabGroup.viewColumn,
  );
  const isIt = (tab: vscode.Tab | undefined) =>
    (tab?.input as { uri?: vscode.Uri } | undefined)?.uri?.toString() === uri;
  const group =
    others.find(({ activeTab }) => isIt(activeTab)) ??
    others.find(({ tabs }) => tabs.some(isIt));
  return group?.viewColumn;
}

/** The file in the active tab, when a custom editor or a text editor shows it. */
function activeFile(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const isEditorTab =
    input instanceof vscode.TabInputCustom ||
    input instanceof vscode.TabInputText;
  return isEditorTab ? input.uri : undefined;
}

/** The note in the active tab, whether this extension's editor or a text editor. */
function activeNote(): string | undefined {
  const uri = activeFile();
  return uri && isMarkdownPath(uri.path) ? uri.toString() : undefined;
}

/** The PDF in the active tab, whether VSCodian PDF's viewer or another editor. */
function activePdf(): string | undefined {
  const uri = activeFile();
  return uri && /\.pdf$/i.test(uri.path) ? uri.toString() : undefined;
}

function textEditor(uri: string) {
  const active = vscode.window.activeTextEditor;
  const editor =
    active?.document.uri.toString() === uri
      ? active
      : vscode.window.visibleTextEditors.find(
          (candidate) => candidate.document.uri.toString() === uri,
        );
  if (!editor) {
    return undefined;
  }
  return {
    text: editor.document.getText(),
    selection: editor.selections
      .map((selection) => editor.document.getText(selection))
      .join("\n"),
  };
}

function treeDataProvider(
  source: TreeSource,
  onDidChangeTreeData: vscode.Event<TreeNode | undefined>,
): vscode.TreeDataProvider<TreeNode> {
  return {
    onDidChangeTreeData,
    getChildren: (node) => (node ? source.children(node) : source.roots()),
    getParent: (node) => source.parent?.(node),
    getTreeItem: treeItem,
  };
}

export const createTree: WorkbenchViews["tree"] = (viewId, source, options) => {
  const changed = new vscode.EventEmitter<TreeNode | undefined>();
  const dragAndDropController = dragWithin(viewId, source);
  const { publishReady, ...treeOptions } = options ?? {};
  const view = vscode.window.createTreeView<TreeNode>(viewId, {
    ...treeOptions,
    ...(dragAndDropController && { dragAndDropController }),
    treeDataProvider: treeDataProvider(source, changed.event),
  });
  const ready = publishReady ? markViewReady(viewId) : undefined;
  return {
    refresh: () => changed.fire(undefined),
    setMessage: (message) => {
      // VS Code removes the message when it is set to undefined; its typing
      // (`message?: string`) does not say so, and deleting the property
      // would not reach the view.
      (view as { message: string | undefined }).message = message;
    },
    reveal: async (node, options) => {
      if (!view.visible) {
        return;
      }
      await view.reveal(node, { select: true, focus: false, ...options });
    },
    expand: async (node) => {
      if (!view.visible) {
        return;
      }
      await view.reveal(node, { expand: true, select: false, focus: false });
    },
    collapseAll: () => collapseAll(view, viewId),
    onExpansionChanged: (listener) => onExpansionChanged(view, listener),
    // TreeItem.id "is used to preserve the selection and expansion state of
    // the tree item" (VS Code API), and treeItem() sets it.
    keepsExpansion: true,
    get visible() {
      return view.visible;
    },
    get selected() {
      return view.selection[0];
    },
    onVisibilityChanged: (listener) =>
      toDisposer(
        view.onDidChangeVisibility((event) => listener(event.visible)),
      ),
    dispose: () => {
      ready?.dispose();
      view.dispose();
      changed.dispose();
    },
  };
};

/** The reader's own opening and closing of rows. */
function onExpansionChanged(
  view: vscode.TreeView<TreeNode>,
  listener: (node: TreeNode, isExpanded: boolean) => void,
): Disposer {
  const subscriptions = [
    view.onDidExpandElement(({ element }) => listener(element, true)),
    view.onDidCollapseElement(({ element }) => listener(element, false)),
  ];
  return () => subscriptions.forEach((subscription) => subscription.dispose());
}

/** Sets the view's ready key (`viewReadyContext`) until the returned handle is disposed. */
function markViewReady(viewId: string): vscode.Disposable {
  const key = viewReadyContext(viewId);
  void vscode.commands.executeCommand("setContext", key, true);
  return new vscode.Disposable(() => {
    void vscode.commands.executeCommand("setContext", key, undefined);
  });
}

/**
 * Row dragging within one tree, for a source that takes drops. The rows
 * travel as objects under the tree's own MIME type, which VS Code hands only
 * to this extension's trees; a drop from anywhere else carries none of it.
 */
function dragWithin(
  viewId: string,
  source: TreeSource,
): vscode.TreeDragAndDropController<TreeNode> | undefined {
  const drop = source.drop?.bind(source);
  if (!drop) {
    return undefined;
  }
  const mimeType = `application/vnd.code.tree.${viewId.toLowerCase()}`;
  return {
    dragMimeTypes: [mimeType],
    dropMimeTypes: [mimeType],
    handleDrag(nodes, transfer) {
      transfer.set(mimeType, new vscode.DataTransferItem(nodes));
    },
    async handleDrop(target, transfer) {
      const nodes: unknown = transfer.get(mimeType)?.value;
      if (!Array.isArray(nodes) || nodes.length !== 1) {
        return;
      }
      await drop(nodes[0] as TreeNode, target);
    },
  };
}

async function collapseAll(
  view: vscode.TreeView<TreeNode>,
  viewId: string,
): Promise<void> {
  if (!view.visible) {
    return;
  }
  await vscode.commands.executeCommand(
    `workbench.actions.treeView.${viewId}.collapseAll`,
  );
}

function collapsibleState(node: TreeNode): vscode.TreeItemCollapsibleState {
  if (node.expanded === undefined) {
    return vscode.TreeItemCollapsibleState.None;
  }
  return node.expanded
    ? vscode.TreeItemCollapsibleState.Expanded
    : vscode.TreeItemCollapsibleState.Collapsed;
}

function treeItem(node: TreeNode): vscode.TreeItem {
  const item = new vscode.TreeItem(node.label, collapsibleState(node));
  item.id = node.id;
  if (node.description !== undefined) {
    item.description = node.description;
  }
  if (node.tooltip !== undefined) {
    item.tooltip = node.tooltip;
  }
  if (node.resourceUri) {
    item.resourceUri = vscode.Uri.parse(node.resourceUri);
  }
  if (node.icon) {
    item.iconPath = new vscode.ThemeIcon(node.icon);
  }
  if (node.command) {
    item.command = {
      title: node.label,
      command: node.command.id,
      ...(node.command.args && { arguments: node.command.args }),
    };
  }
  return item;
}

function createStatus(
  id: string,
  priority: number,
  options?: { alignment?: "left" | "right" },
): StatusHandle {
  const alignment =
    options?.alignment === "left"
      ? vscode.StatusBarAlignment.Left
      : vscode.StatusBarAlignment.Right;
  const item = vscode.window.createStatusBarItem(id, alignment, priority);
  return {
    show: (text, tooltip, command) => {
      item.text = text;
      item.tooltip = tooltip;
      item.command = command;
      item.show();
    },
    hide: () => item.hide(),
    dispose: () => item.dispose(),
  };
}
