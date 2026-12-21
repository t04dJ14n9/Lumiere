import * as vscode from "vscode";
import {
  PANEL_CONTROL_COMMANDS,
  panelControlViews,
  type PanelControlsState,
  type PanelControlView,
} from "../../../shared/panel-controls";
import {
  parseVsCodeToolbarMode,
  showStatusBarButtons,
} from "../../../shared/toolbar-settings";
import type { ViewState } from "../../../shared/view-state";
import type { PdfPanel } from "../pdf/panel";
import type { PdfPanels } from "../pdf/panels";
import { currentPageColors } from "./page-colors";
import { SECTION } from "./preferences";
import { statusBarPriority, STATUS_BAR_ORDER } from "./status-bar-layout";

/** What an entry shows: its icon, as VS Code writes one in a status bar's text, then its text. */
function entryText({ icon, text }: PanelControlView): string {
  if (icon === undefined) {
    return text;
  }
  return text === "" ? `$(${icon})` : `$(${icon}) ${text}`;
}

/** What the controls show of the active PDF. */
function controlsState(panel: PdfPanel, view: ViewState): PanelControlsState {
  return {
    view,
    history: {
      back: panel.historyButtons.back,
      forward: panel.historyButtons.forward,
    },
    pageColors: currentPageColors(),
  };
}

/**
 * Status bar entries, in their order from left to right (see
 * `STATUS_BAR_ORDER`): history, find, View, page colors, "Page 4 / 15",
 * previous/next page, zoom label and buttons. What each shows and runs is
 * `panelControlViews`, the same as the side panel's strip. Optional buttons
 * show only when `toolbar.statusBarButtons` asks for them. Made when the bar
 * is, not when this module loads: their text is in the reader's language.
 */
export class StatusBar implements vscode.Disposable {
  private readonly items = new Map<string, vscode.StatusBarItem>();
  private readonly subscription: vscode.Disposable;

  constructor(private readonly panels: PdfPanels) {
    for (const id of STATUS_BAR_ORDER) {
      this.items.set(
        id,
        vscode.window.createStatusBarItem(
          `vscodian.pdf.${id}`,
          vscode.StatusBarAlignment.Right,
          statusBarPriority(id),
        ),
      );
    }
    this.subscription = panels.onDidChange(() => this.update());
    this.update();
  }

  update(): void {
    const panel = this.panels.active;
    const view = panel?.view;
    const configuration = vscode.workspace.getConfiguration(SECTION);
    if (
      !panel ||
      !view ||
      parseVsCodeToolbarMode(configuration.get("mode")) !== "chrome"
    ) {
      this.hideAll();
      return;
    }
    const buttons = showStatusBarButtons(configuration.get("statusBarButtons"));
    const mac = process.platform === "darwin";
    for (const control of panelControlViews(controlsState(panel, view), {
      mac,
    })) {
      const entry = this.items.get(control.id)!;
      if (control.isButton && !buttons) {
        entry.hide();
        continue;
      }
      entry.name = control.name;
      entry.text = entryText(control);
      entry.tooltip = control.tooltip;
      entry.command = control.enabled
        ? PANEL_CONTROL_COMMANDS[control.id]
        : undefined;
      entry.show();
    }
  }

  private hideAll(): void {
    for (const entry of this.items.values()) {
      entry.hide();
    }
  }

  dispose(): void {
    this.subscription.dispose();
    for (const entry of this.items.values()) {
      entry.dispose();
    }
  }
}
