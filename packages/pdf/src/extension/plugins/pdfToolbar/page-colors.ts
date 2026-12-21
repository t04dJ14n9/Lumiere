import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import {
  cyclePageColors,
  pageColorsLabel,
  parsePageColors,
  resolveEffective,
  type PageColorsState,
  type ThemeKind,
} from "../../../shared/page-colors";
import type { PdfPanels } from "../pdf/panels";
import type { PdfSettings } from "../../settings";

const KEY = "vscodian.pdf.pageColors";

function themeKind(): ThemeKind {
  return vscode.window.activeColorTheme.kind as ThemeKind;
}

function setting(): ReturnType<typeof parsePageColors> {
  return parsePageColors(vscode.workspace.getConfiguration().get(KEY));
}

/**
 * The setting, and the paper it makes now from it and (when Follow) the
 * active theme: what the status bar and the side panel's strip show.
 */
export function currentPageColors(): PageColorsState {
  const current = setting();
  return {
    setting: current,
    effective: resolveEffective(current, themeKind()),
  };
}

/** Push the current page colors to every open viewer. */
export function publishPageColors(panels: PdfPanels): void {
  const state = currentPageColors();
  for (const panel of panels.all) {
    panel.setPageColors(state);
  }
}

/** Cycle Follow → Normal → Dark and write the setting. */
export async function cycleAndPublish(
  settings: PdfSettings,
  panels: PdfPanels,
): Promise<void> {
  const next = cyclePageColors(setting());
  await settings.update(KEY, next);
  publishPageColors(panels);
  void vscode.window.setStatusBarMessage(
    t("PDF: page colors {0}", pageColorsLabel(next)),
    3_000,
  );
}

/**
 * Follow setting and theme-kind changes. Theme listeners only matter while
 * Follow is selected; setting changes always republish. New panels get the
 * current page colors.
 */
export function watchPageColors(panels: PdfPanels): vscode.Disposable {
  return vscode.Disposable.from(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(KEY)) {
        publishPageColors(panels);
      }
    }),
    vscode.window.onDidChangeActiveColorTheme(() => {
      if (setting() === "follow") {
        publishPageColors(panels);
      }
    }),
    panels.onDidOpen((panel) => {
      panel.setPageColors(currentPageColors());
    }),
  );
}
