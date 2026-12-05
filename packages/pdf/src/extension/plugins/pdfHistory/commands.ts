import * as vscode from "vscode";
import { HISTORY_COMMAND_IDS } from "../../../shared/command-ids";
import { commandTarget } from "../pdf/panel-target";
import type { PdfPanels } from "../pdf/panels";
import type { Direction, PdfHistories } from "./histories";

/**
 * Back and Forward, in the active editor, or in the one a side panel's
 * control names (`PanelTarget`), which goes even when it is not the active one.
 */
export function registerHistoryCommands(
  panels: PdfPanels,
  histories: PdfHistories,
): vscode.Disposable {
  const traverse = (direction: Direction) => (argument?: unknown) => {
    const target = commandTarget(panels, argument);
    return histories.traverse(target?.panel, direction, {
      fromOwnPanel: target?.named === true,
    });
  };
  return vscode.Disposable.from(
    vscode.commands.registerCommand(
      HISTORY_COMMAND_IDS.historyBack,
      traverse("back"),
    ),
    vscode.commands.registerCommand(
      HISTORY_COMMAND_IDS.historyForward,
      traverse("forward"),
    ),
  );
}
