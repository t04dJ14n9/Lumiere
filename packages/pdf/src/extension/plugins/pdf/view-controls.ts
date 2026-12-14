import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import {
  PAGE_LAYOUTS,
  SCROLL_DIRECTIONS,
  SCROLL_MODES,
} from "../../../shared/view-options";
import type { ViewerAction, ViewState } from "../../../shared/view-state";
import type { PdfPanels } from "./panels";
import { commandTarget, PanelTarget } from "../../panel-target";
import {
  SETTINGS_COMMAND_IDS,
  VIEW_COMMAND_IDS,
  VIEW_CONTROL_COMMAND_IDS,
} from "../../../shared/command-ids";

type Choice = vscode.QuickPickItem & {
  action?: ViewerAction;
  command?: string;
};

/**
 * The View picker. Layout and scrolling commands are registered with the
 * other view actions (`registerViewCommands`), with exactly the same actions
 * as the viewer's View group.
 */
export function registerViewControls(panels: PdfPanels): vscode.Disposable {
  return vscode.commands.registerCommand(
    VIEW_CONTROL_COMMAND_IDS.selectView,
    (argument?: unknown) => selectView(panels, argument),
  );
}

/**
 * The View picker: zoom, page layout, scrolling and direction in one list,
 * for the active PDF or the one `argument` names (`PanelTarget`).
 */
async function selectView(panels: PdfPanels, argument: unknown): Promise<void> {
  const target = commandTarget(panels, argument);
  const view = target?.panel.view;
  if (!target || !view) {
    return;
  }
  const { panel } = target;
  const choice = await vscode.window.showQuickPick(viewChoices(view), {
    title: t("PDF View"),
    placeHolder: t("Choose zoom, layout or scrolling"),
  });
  if (!choice || !target.isCurrent()) {
    return;
  }
  if (choice.action) {
    panel.act(choice.action);
  } else if (choice.command) {
    await vscode.commands.executeCommand(choice.command);
  } else {
    // "Custom percentage…" opens the zoom picker, for this editor.
    await vscode.commands.executeCommand(
      VIEW_COMMAND_IDS.selectZoom,
      new PanelTarget(panel),
    );
  }
}

const section = (label: string): Choice => ({
  label,
  kind: vscode.QuickPickItemKind.Separator,
});

const current = (active: boolean) =>
  active ? { description: t("current") } : {};

function viewChoices(view: ViewState): Choice[] {
  return [
    section(t("Zoom")),
    {
      label: t("Fit width"),
      ...current(view.fit === "width"),
      action: { action: "fitWidth" },
    },
    {
      label: t("Fit page"),
      ...current(view.fit === "page"),
      action: { action: "fitPage" },
    },
    {
      label: t("Actual size (100%)"),
      ...current(!view.fit && (view.zoom === 100 || view.zoom === "actual")),
      action: { action: "actualSize" },
    },
    { label: t("Custom percentage…") },
    section(t("Page layout")),
    ...PAGE_LAYOUTS.map((item) => ({
      label: item.label,
      ...current(view.pageLayout === item.value),
      action: { action: "setPageLayout", pageLayout: item.value } as const,
    })),
    section(t("Scrolling")),
    ...SCROLL_MODES.map((item) => ({
      label: item.label,
      ...current(view.scrollMode === item.value),
      action: { action: "setScrollMode", scrollMode: item.value } as const,
    })),
    section(t("Direction")),
    ...SCROLL_DIRECTIONS.map((item) => ({
      label: item.label,
      ...current(view.scrollDirection === item.value),
      action: {
        action: "setScrollDirection",
        scrollDirection: item.value,
      } as const,
    })),
    section(t("More")),
    {
      label: `$(settings-gear) ${t("Settings…")}`,
      command: SETTINGS_COMMAND_IDS.openSettings,
    },
  ];
}
