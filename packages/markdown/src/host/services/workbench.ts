import * as vscode from "vscode";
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
import { createLumierePanel } from "../panel-adapter";
import { toDisposer } from "./documents";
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
    ask: async (message, actions) =>
      vscode.window.showInformationMessage(
        message,
        { modal: true },
        ...actions,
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
    statusBar: true,
    status: createStatus,
    panel: createLumierePanel(extensionUri),
  };
}

export function createActiveEditor(): ActiveEditor {
  return {
    note: activeNote,
    pdf: activePdf,
    onNoteChanged: (listener) => {
      const subscriptions = [
        vscode.window.tabGroups.onDidChangeTabs(() => listener()),
        vscode.window.tabGroups.onDidChangeTabGroups(() => listener()),
      ];
      return () => subscriptions.forEach((item) => item.dispose());
    },
    textEditor,
    revealInTextEditor,
    onTextSelectionChanged: (listener) =>
      toDisposer(
        vscode.window.onDidChangeTextEditorSelection(() => listener()),
      ),
    closeSiblingTabs: closeToggleSiblingTabs,
    hasTextEditor: true,
  };
}

/** The file in the active tab, when it is shown in this editor, a custom editor or a text editor. */
function activeFile(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const isEditorTab =
    input instanceof vscode.TabInputCustom ||
    input instanceof vscode.TabInputText;
  return isEditorTab ? input.uri : undefined;
}

/** The note in the active tab, whether this editor's or a text editor's. */
function activeNote(): string | undefined {
  const uri = activeFile();
  return uri && isMarkdownPath(uri.path) ? uri.toString() : undefined;
}

/** The PDF in the active tab, whether Lumiere PDF's viewer or another editor's. */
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

/**
 * Moves the caret of the text editor in the active tab, if it shows `uri`.
 * Nothing is awaited before the caret moves, so a tab switch cannot bring a
 * tab the reader just left back.
 */
async function revealInTextEditor(
  uri: string,
  offset: number,
): Promise<boolean> {
  const group = vscode.window.tabGroups.activeTabGroup;
  const input = group.activeTab?.input;
  const editor = vscode.window.visibleTextEditors.find(
    (candidate) =>
      candidate.viewColumn === group.viewColumn &&
      candidate.document.uri.toString() === uri,
  );
  if (
    !(input instanceof vscode.TabInputText) ||
    input.uri.toString() !== uri ||
    !editor
  ) {
    return false;
  }
  // The document's text is the file's, CRLF included, as the offset is.
  const position = editor.document.positionAt(offset);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(
    new vscode.Range(position, position),
    vscode.TextEditorRevealType.InCenterIfOutsideViewport,
  );
  await vscode.window.showTextDocument(editor.document, {
    viewColumn: group.viewColumn,
  });
  return true;
}

const createTree: WorkbenchViews["tree"] = (viewId, source, options) => {
  const changed = new vscode.EventEmitter<TreeNode | undefined>();
  const expansion = new Map<string, boolean>();
  const dragAndDropController = dragWithin(viewId, source);
  const view = vscode.window.createTreeView<TreeNode>(viewId, {
    ...options,
    ...(dragAndDropController && { dragAndDropController }),
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getChildren: (node) => (node ? source.children(node) : source.roots()),
      getParent: (node) => source.parent?.(node),
      getTreeItem: (node) => treeItem(withExpansion(node, expansion)),
    },
  });
  const ready = markViewReady(viewId);
  return {
    refresh: () => {
      expansion.clear();
      changed.fire(undefined);
    },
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
      // A parent opened by reveal must be recorded. Collapse refreshes this
      // node, and VS Code applies the new collapsibleState only when it
      // changed. Leaves omit `expanded` and stay non-collapsible.
      if (options?.expand && node.expanded !== undefined) {
        expansion.set(node.id, true);
      }
      await view.reveal(node, { select: true, focus: false, ...options });
    },
    expand: async (node) => {
      if (!view.visible) {
        return;
      }
      expansion.set(node.id, true);
      await view.reveal(node, { expand: true, select: false, focus: false });
    },
    collapse: async (node) => {
      if (!view.visible) {
        return;
      }
      expansion.set(node.id, false);
      // Element-scoped refresh preserves the stable TreeItem id.
      changed.fire(node);
    },
    collapseAll: () => collapseAll(view, expansion, viewId),
    // TreeItem.id "is used to preserve the selection and expansion state of
    // the tree item" (VS Code API), and treeItem() sets it.
    keepsExpansion: true,
    get visible() {
      return view.visible;
    },
    onVisibilityChanged: (listener) =>
      toDisposer(
        view.onDidChangeVisibility((event) => listener(event.visible)),
      ),
    dispose: () => vscode.Disposable.from(view, changed, ready).dispose(),
  };
};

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
  expansion: Map<string, boolean>,
  viewId: string,
): Promise<void> {
  if (!view.visible) {
    return;
  }
  expansion.clear();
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

/** `expanded` follows an accordion override when one was recorded. */
function withExpansion(
  node: TreeNode,
  expansion: Map<string, boolean>,
): TreeNode {
  const override = expansion.get(node.id);
  if (override === undefined) {
    return node;
  }
  return { ...node, expanded: override };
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

const pick: Dialogs["pick"] = (options) => {
  const quickPick = vscode.window.createQuickPick<
    vscode.QuickPickItem & { index: number }
  >();
  quickPick.placeholder = options.placeholder;
  // The items are already ranked; VS Code must not filter or re-sort them.
  quickPick.matchOnDescription = false;
  (quickPick as { sortByLabel?: boolean }).sortByLabel = false;
  let items = options.items("");
  const show = () => {
    quickPick.items = pickRows(items);
  };
  show();
  quickPick.onDidChangeValue((query) => {
    items = options.items(query);
    show();
  });
  return new Promise((resolve) => {
    quickPick.onDidAccept(() => {
      const item = items[quickPick.selectedItems[0]?.index ?? -1];
      resolve({ ...(item && { item }), query: quickPick.value });
      quickPick.hide();
    });
    quickPick.onDidHide(() => {
      resolve(undefined);
      quickPick.dispose();
    });
    quickPick.show();
  });
};

const pickMany: Dialogs["pickMany"] = (options) => {
  const quickPick = vscode.window.createQuickPick<
    vscode.QuickPickItem & { index: number }
  >();
  quickPick.placeholder = options.placeholder;
  quickPick.canSelectMany = true;
  const rows = options.items.map((item, index) => ({
    label: item.label,
    ...(item.description === undefined
      ? {}
      : { description: item.description }),
    ...(item.detail === undefined ? {} : { detail: item.detail }),
    index,
  }));
  quickPick.items = rows;
  quickPick.selectedItems = rows;
  return new Promise((resolve) => {
    quickPick.onDidAccept(() => {
      // VS Code lists the selection in the order it was ticked.
      const ticked = quickPick.selectedItems.map(({ index }) => index);
      resolve(
        ticked
          .sort((a, b) => a - b)
          .map((index) => options.items[index]!.value),
      );
      quickPick.hide();
    });
    quickPick.onDidHide(() => {
      resolve(undefined);
      quickPick.dispose();
    });
    quickPick.show();
  });
};

/** Quick pick rows, with a separator above each new group. */
function pickRows(
  items: readonly {
    label: string;
    description?: string;
    detail?: string;
    group?: string;
  }[],
): (vscode.QuickPickItem & { index: number })[] {
  const shown: (vscode.QuickPickItem & { index: number })[] = [];
  let group: string | undefined;
  items.forEach((item, index) => {
    if (item.group !== undefined && item.group !== group) {
      shown.push({
        label: item.group,
        kind: vscode.QuickPickItemKind.Separator,
        index: -1,
      });
    }
    group = item.group;
    shown.push({
      label: item.label,
      ...(item.description === undefined
        ? {}
        : { description: item.description }),
      ...(item.detail === undefined ? {} : { detail: item.detail }),
      alwaysShow: true,
      index,
    });
  });
  return shown;
}
