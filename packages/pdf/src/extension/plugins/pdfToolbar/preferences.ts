import * as vscode from "vscode";
import {
  parseVsCodeToolbarMode,
  type ToolbarSettings,
} from "../../../shared/toolbar-settings";

export const SECTION = "vscodian.pdf.toolbar";

/** The toolbar settings the viewers need, from the settings. */
export class ToolbarPreferences implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly subscription = vscode.workspace.onDidChangeConfiguration(
    (event) => {
      if (event.affectsConfiguration(SECTION)) {
        this.changed.fire();
      }
    },
  );

  get settings(): ToolbarSettings {
    return {
      mode: parseVsCodeToolbarMode(
        vscode.workspace.getConfiguration(SECTION).get("mode"),
      ),
    };
  }

  dispose(): void {
    this.subscription.dispose();
    this.changed.dispose();
  }
}
