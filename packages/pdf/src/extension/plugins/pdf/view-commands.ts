import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import {
  parsePageInput,
  parseZoomInput,
  zoomLabel,
  type ViewerAction,
  type ViewState,
} from "../../../shared/view-state";
import { VIEW_ACTION_COMMANDS } from "../../../shared/view-commands";
import { ZOOM_STEPS } from "../../../shared/zoom-steps";
import type { PdfPanels } from "./panels";
import { commandTarget } from "../../panel-target";
import {
  SIDE_PANEL_COMMAND_IDS,
  VIEW_COMMAND_IDS,
} from "../../../shared/command-ids";

/**
 * The commands behind the viewer's controls, wherever they are: the editor
 * title actions, the status bar, keybindings, the command palette and the
 * viewer's own toolbar. Each acts on the PDF in the active editor, or in the
 * editor a side panel's control names (`PanelTarget`).
 */
export function registerViewCommands(panels: PdfPanels): vscode.Disposable {
  return vscode.Disposable.from(
    ...VIEW_ACTION_COMMANDS.map(({ id, action }) =>
      vscode.commands.registerCommand(id, (argument?: unknown) =>
        commandTarget(panels, argument)?.panel.act(action),
      ),
    ),
    // Show and Hide are the same toggle: each is offered only while it applies.
    ...Object.values(SIDE_PANEL_COMMAND_IDS).map((id) =>
      vscode.commands.registerCommand(id, () =>
        panels.active?.sidePanel.toggle(),
      ),
    ),
    vscode.commands.registerCommand(
      VIEW_COMMAND_IDS.goToPage,
      (argument?: unknown) => goToPage(panels, argument),
    ),
    vscode.commands.registerCommand(
      VIEW_COMMAND_IDS.selectZoom,
      (argument?: unknown) => selectZoom(panels, argument),
    ),
  );
}

/**
 * Open a page of the PDF: the one given as `argument` (by another extension or
 * a keybinding's `args`), else ask for it.
 */
async function goToPage(panels: PdfPanels, argument: unknown): Promise<void> {
  const target = commandTarget(panels, argument);
  const view = target?.panel.view;
  if (!target || !view) {
    return;
  }
  const { panel } = target;
  if (
    typeof argument === "number" &&
    Number.isSafeInteger(argument) &&
    argument >= 1
  ) {
    panel.act({ action: "goToPage", page: argument });
    return;
  }
  const text = await vscode.window.showInputBox({
    title: t("Go to Page"),
    prompt: t("Type a page number between 1 and {0}", view.pageCount),
    value: String(view.page),
    valueSelection: [0, String(view.page).length],
    validateInput: (value) =>
      parsePageInput(value, view.pageCount) === undefined
        ? t("Type a page number between 1 and {0}", view.pageCount)
        : undefined,
  });
  const page =
    text === undefined ? undefined : parsePageInput(text, view.pageCount);
  // The editor may have closed while the box was open.
  if (page !== undefined && target.isCurrent()) {
    panel.act({ action: "goToPage", page });
  }
}

type ZoomItem = vscode.QuickPickItem & { action: ViewerAction };

/** `current` beside the item that is in effect. */
const current = (on: boolean): { description?: string } =>
  on ? { description: t("current") } : {};

/** Zoom levels offered in the picker, in percent. */
const PICKER_ZOOMS = ZOOM_STEPS.filter((step) => step >= 0.5).map((step) =>
  Math.round(step * 100),
);

/**
 * Pick a zoom for the PDF: fit width, fit page, a level, or one typed in
 * (such as 140). With a level given as `argument`, set it without asking.
 */
async function selectZoom(panels: PdfPanels, argument: unknown): Promise<void> {
  const target = commandTarget(panels, argument);
  const view = target?.panel.view;
  if (!target || !view) {
    return;
  }
  const { panel } = target;
  if (
    typeof argument === "number" &&
    Number.isFinite(argument) &&
    argument > 0
  ) {
    panel.act({ action: "setZoom", percent: argument });
    return;
  }
  const choice = await pickZoom(view, zoomItems(view));
  if (choice && target.isCurrent()) {
    panel.act(choice.action);
  }
}

/** The fits, actual size and the zoom levels, the current one marked. */
function zoomItems(view: ViewState): ZoomItem[] {
  return [
    {
      label: `$(arrow-both) ${t("Fit Width")}`,
      ...current(view.fit === "width"),
      action: { action: "fitWidth" },
    },
    {
      label: `$(screen-full) ${t("Fit Page")}`,
      ...current(view.fit === "page"),
      action: { action: "fitPage" },
    },
    {
      label: `$(symbol-numeric) ${t("Actual size (100%)")}`,
      ...current(!view.fit && (view.zoom === 100 || view.zoom === "actual")),
      action: { action: "actualSize" },
    },
    {
      label: "",
      kind: vscode.QuickPickItemKind.Separator,
      action: { action: "fitPage" },
    },
    ...PICKER_ZOOMS.map((level): ZoomItem => ({
      label: `${level}%`,
      ...current(!view.fit && level === view.zoomPercent),
      action: { action: "setZoom", percent: level },
    })),
  ];
}

/** A quick pick over `fixed` that also offers a typed level first. */
async function pickZoom(
  view: ViewState,
  fixed: ZoomItem[],
): Promise<ZoomItem | undefined> {
  const picker = vscode.window.createQuickPick<ZoomItem>();
  picker.title = t("Zoom (now {0})", zoomLabel(view));
  picker.placeholder = t("Pick a zoom, or type one such as 140");
  picker.items = fixed;
  picker.matchOnDescription = false;
  picker.onDidChangeValue((value) => {
    const typed = parseZoomInput(value);
    // The fixed entries still filter as usual.
    picker.items =
      typed === undefined
        ? fixed
        : [
            {
              label: `${Math.round(typed * 10) / 10}%`,
              description: t("typed"),
              alwaysShow: true,
              action: { action: "setZoom", percent: typed },
            },
            ...fixed,
          ];
  });
  const choice = await new Promise<ZoomItem | undefined>((resolve) => {
    picker.onDidAccept(() => {
      resolve(picker.selectedItems[0]);
      picker.hide();
    });
    picker.onDidHide(() => resolve(undefined));
    picker.show();
  });
  picker.dispose();
  return choice;
}
