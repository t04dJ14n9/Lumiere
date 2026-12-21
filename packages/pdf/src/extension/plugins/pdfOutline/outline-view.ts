import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import type { OutlineItem } from "../../../shared/messages";
import { flattenOutlineForPicker } from "../../../shared/outline";
import type { PdfSettings } from "../../settings";
import type {
  OutlineHub,
  TreeHandle,
  TreeNode,
  TreeSource,
} from "@workshop/markdown/host";
import type { PdfPanel } from "../pdf/panel";
import type { PdfPanels } from "../pdf/panels";
import { OUTLINE_COMMAND_IDS } from "../../../shared/command-ids";
import {
  FOLLOW_SETTING,
  OutlineFollower,
  type OutlineTree,
} from "./outline-follower";

export function registerOutlineView(
  panels: PdfPanels,
  settings: PdfSettings,
  log: Pick<vscode.LogOutputChannel, "warn">,
  hub: OutlineHub,
): vscode.Disposable {
  let disposed = false;
  const provider = new OutlineProvider(() => tree.refresh());
  const tree = hub.attach("pdf", provider);
  const follower = new OutlineFollower(tree, provider, panels, log);
  const registration = vscode.Disposable.from(
    // First, so nothing that is still running reveals into a disposed view.
    follower,
    new vscode.Disposable(() => tree.dispose()),
    panels.onDidChange(() => {
      const changed = provider.refresh(panels.active?.outline);
      tree.setMessage(outlineMessage(panels.active));
      follower.treeChanged(changed);
    }),
    new vscode.Disposable(
      tree.onVisibilityChanged(() => {
        follower.treeChanged(true);
      }),
    ),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(FOLLOW_SETTING)) {
        follower.applySetting();
      }
    }),
    ...outlineCommands({
      panels,
      hub,
      tree,
      provider,
      follower,
      settings,
      isDisposed: () => disposed,
    }),
  );
  provider.refresh(panels.active?.outline);
  tree.setMessage(outlineMessage(panels.active));
  follower.applySetting();
  return new vscode.Disposable(() => {
    disposed = true;
    registration.dispose();
  });
}

/** The PDF's text while the Outline view shows its rows; undefined when the PDF has a bookmark list. */
function outlineMessage(panel: PdfPanel | undefined): string | undefined {
  if (!panel) {
    return undefined;
  }
  if (panel.outline === undefined) {
    return t("Reading the outline…");
  }
  return panel.outline.length === 0 ? t("This PDF has no outline.") : undefined;
}

interface OutlineParts {
  panels: PdfPanels;
  hub: OutlineHub;
  tree: TreeHandle;
  provider: OutlineProvider;
  follower: OutlineFollower;
  settings: PdfSettings;
  isDisposed: () => boolean;
}

function outlineCommands(parts: OutlineParts): vscode.Disposable[] {
  const { hub, follower, settings } = parts;
  return [
    vscode.commands.registerCommand(OUTLINE_COMMAND_IDS.expandOutline, () =>
      expandAll(parts),
    ),
    vscode.commands.registerCommand(
      OUTLINE_COMMAND_IDS.enableOutlineFollowCursor,
      () => follower.setEnabled(true, settings),
    ),
    vscode.commands.registerCommand(
      OUTLINE_COMMAND_IDS.disableOutlineFollowCursor,
      () => follower.setEnabled(false, settings),
    ),
    // Toolbar / command palette: show the outline, or hide the side bar it is
    // shown in. Ctrl+Alt+O uses separate keybindings (focus vs closeSidebar by
    // focusedView) so it still reveals bookmark titles when the side bar is open.
    vscode.commands.registerCommand(OUTLINE_COMMAND_IDS.toggleOutline, () =>
      vscode.commands.executeCommand(
        hub.shown
          ? "workbench.action.closeSidebar"
          : "vscodian.markdown.outline.focus",
      ),
    ),
    vscode.commands.registerCommand(
      OUTLINE_COMMAND_IDS.goToOutlineItem,
      (page: unknown, top?: unknown) => {
        // A tree click: the row stays where the pointer is.
        if (typeof page === "number") {
          follower.jumpedTo(page, typeof top === "number" ? top : undefined);
        }
        return goToOutlineItem(parts, page, top);
      },
    ),
  ];
}

/**
 * Navigate to an outline destination: with a page (tree click), go there; with
 * no page (palette / Ctrl/Cmd+Shift+O), offer a searchable Quick Pick of
 * bookmarks — the PDF counterpart of Go to Symbol / Markdown Go to Heading.
 *
 * `panel.outline` is `undefined` while the viewer is still reading bookmarks
 * (see PdfPanel.load); only a real `[]` means the PDF has no outline. The
 * picker stays open and refreshes when the outline arrives or is replaced.
 */
type OutlinePick = vscode.QuickPickItem & {
  page: number;
  top?: number;
  /** Outline array identity that produced this row; must still be current. */
  outline: OutlineItem[];
};

function refreshOutlinePicker(
  picker: vscode.QuickPick<OutlinePick>,
  panel: PdfPanel,
  panels: PdfPanels,
  isDisposed: () => boolean,
): void {
  if (isDisposed() || panels.active !== panel) {
    picker.hide();
    return;
  }
  const outline = panel.outline;
  if (outline === undefined) {
    picker.busy = true;
    picker.placeholder = t("Loading outline…");
    picker.items = [];
    return;
  }
  picker.busy = false;
  const entries = flattenOutlineForPicker(outline);
  picker.items = entries.map((entry) => ({
    label: entry.title,
    description: entry.description,
    ...(entry.detail ? { detail: entry.detail } : {}),
    page: entry.page,
    ...(entry.top !== undefined ? { top: entry.top } : {}),
    outline,
  }));
  picker.placeholder = entries.length
    ? t("Go to outline item…")
    : t("No outline in this PDF.");
}

async function pickOutlineDestination(
  panel: PdfPanel,
  panels: PdfPanels,
  isDisposed: () => boolean,
): Promise<OutlinePick | undefined> {
  const picker = vscode.window.createQuickPick<OutlinePick>();
  picker.title = t("Go to Outline Item");
  picker.matchOnDescription = true;
  picker.matchOnDetail = true;
  // Replacing picker items resets the selection, even on a page-only update.
  let shown: { outline: OutlineItem[] | undefined } | undefined;
  const applyOutline = (): void => {
    const isHere = !isDisposed() && panels.active === panel;
    if (isHere && shown && shown.outline === panel.outline) {
      return;
    }
    shown = { outline: panel.outline };
    refreshOutlinePicker(picker, panel, panels, isDisposed);
  };
  applyOutline();
  const subscription = panels.onDidChange(applyOutline);
  const choice = await new Promise<OutlinePick | undefined>((resolve) => {
    picker.onDidAccept(() => {
      resolve(picker.selectedItems[0]);
      picker.hide();
    });
    picker.onDidHide(() => resolve(undefined));
    picker.show();
  });
  subscription.dispose();
  picker.dispose();
  return choice;
}

async function goToOutlineItem(
  { panels, isDisposed }: OutlineParts,
  page: unknown,
  top?: unknown,
): Promise<void> {
  if (typeof page === "number") {
    panels.active?.goTo({ page }, typeof top === "number" ? top : undefined);
    return;
  }
  const panel = panels.active;
  if (!panel || isDisposed()) {
    return;
  }
  const choice = await pickOutlineDestination(panel, panels, isDisposed);
  // Reject after dispose, editor switch/close, or outline reload (stale page/top).
  if (
    isDisposed() ||
    !choice ||
    panels.active !== panel ||
    panel.outline !== choice.outline
  ) {
    return;
  }
  panel.goTo({ page: choice.page }, choice.top);
}

/**
 * VS Code caps reveal's expansion depth per call.
 */
async function expandAll({
  panels,
  tree,
  provider,
  follower,
}: OutlineParts): Promise<void> {
  const panel = panels.active;
  const outline = panel?.outline;
  const stale = () =>
    follower.isDisposed ||
    panels.active !== panel ||
    panel?.outline !== outline ||
    !tree.visible;
  for (const item of provider.nodes.filter(isParent)) {
    if (stale()) {
      return;
    }
    try {
      await tree.reveal(provider.toNode(item), {
        expand: true,
        select: false,
        focus: false,
      });
    } catch (error) {
      if (stale()) {
        return;
      }
      throw error;
    }
  }
}

function isParent(item: OutlineItem): boolean {
  return item.children.length > 0;
}

/**
 * The bookmarks as the Outline view's rows. The follower reads the same
 * bookmarks as OutlineItems. A row's id is its outline's generation and its
 * path of indices: VS Code keeps a row's open state by id, so another PDF's rows
 * must not inherit it.
 */
class OutlineProvider implements TreeSource, OutlineTree {
  private outline: OutlineItem[] | undefined;
  private readonly parents = new Map<OutlineItem, OutlineItem>();
  private readonly ids = new Map<OutlineItem, string>();
  private readonly items = new Map<string, OutlineItem>();
  /** Counts the outlines seen, so no row of one outline shares an id with another's. */
  private generation = 0;
  private accordion = false;
  nodes: OutlineItem[] = [];

  constructor(private readonly notify: () => void) {}

  /** Whether the outline is a different one; its rows are rebuilt then. */
  refresh(outline: OutlineItem[] | undefined): boolean {
    if (outline === this.outline) {
      return false;
    }
    this.outline = outline;
    this.parents.clear();
    this.ids.clear();
    this.items.clear();
    this.nodes = [];
    this.visit(outline ?? [], undefined, String(++this.generation));
    this.notify();
    return true;
  }

  private visit(
    items: OutlineItem[],
    parent: OutlineItem | undefined,
    prefix: string,
  ): void {
    items.forEach((item, index) => {
      const id = `${prefix}/${index}`;
      this.nodes.push(item);
      this.ids.set(item, id);
      this.items.set(id, item);
      if (parent) {
        this.parents.set(item, parent);
      }
      this.visit(item.children, item, id);
    });
  }

  /**
   * Follow Cursor's accordion: every branch starts closed and following
   * opens the reading position's path. VS Code would apply an open start
   * state after the follower closed the tree, leaving other parts open.
   */
  setAccordion(on: boolean): void {
    if (on !== this.accordion) {
      this.accordion = on;
      this.notify();
    }
  }

  getChildren(item?: OutlineItem): OutlineItem[] {
    return item ? item.children : (this.outline ?? []);
  }

  /** Required by reveal for both following and expanding nested rows. */
  getParent(item: OutlineItem): OutlineItem | undefined {
    return this.parents.get(item);
  }

  /** Top-level bookmarks start expanded, deeper ones (and all, with the accordion) collapsed. */
  toNode(item: OutlineItem): TreeNode {
    const hasChildren = item.children.length > 0;
    return {
      id: this.ids.get(item) ?? "",
      label: item.title,
      ...(item.page !== undefined && {
        description: String(item.page),
        tooltip: t("{0} — page {1}", item.title, item.page),
        command: {
          id: OUTLINE_COMMAND_IDS.goToOutlineItem,
          args: [item.page, item.top],
        },
      }),
      ...(hasChildren && {
        expanded: !this.accordion && this.outline?.includes(item) === true,
      }),
    };
  }

  roots(): TreeNode[] {
    return (this.outline ?? []).map((item) => this.toNode(item));
  }

  children(node: TreeNode): TreeNode[] {
    const item = this.items.get(node.id);
    return item ? item.children.map((child) => this.toNode(child)) : [];
  }

  parent(node: TreeNode): TreeNode | undefined {
    const item = this.items.get(node.id);
    const parent = item && this.parents.get(item);
    return parent && this.toNode(parent);
  }
}
