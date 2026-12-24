import * as vscode from "vscode";
import type { Dialogs } from "../../shared/host";

/** VS Code's quick picks, as the `dialogs` service offers them. */
export const pick: Dialogs["pick"] = (options) => {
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
  const active = quickPick.items.filter((row) => items[row.index]?.active);
  if (active.length > 0) {
    quickPick.activeItems = active;
  }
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

export const pickMany: Dialogs["pickMany"] = (options) => {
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
