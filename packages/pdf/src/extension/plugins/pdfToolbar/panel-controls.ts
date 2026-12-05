import * as vscode from "vscode";
import { PANEL_CONTROL_COMMANDS } from "../../../shared/panel-controls";
import { PanelTarget } from "../pdf/panel-target";
import type { PdfPanels } from "../pdf/panels";

/**
 * The strip of controls at the foot of a viewer's side panel, for an editor
 * in a window that has no status bar. The viewer sends only which control
 * was pressed (`panelControl`, checked against the allowlist); each runs the
 * command its status bar entry runs, for the editor that sent it.
 */
export function registerPanelControls(panels: PdfPanels): vscode.Disposable {
  const subscription = panels.handle("panelControl", (panel, message) =>
    vscode.commands.executeCommand(
      PANEL_CONTROL_COMMANDS[message.control],
      new PanelTarget(panel),
    ),
  );
  return new vscode.Disposable(() => subscription.dispose());
}
