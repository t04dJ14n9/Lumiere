import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import {
  createWorkbenchTree,
  OUTLINE_SIDE_CONTEXT,
  OUTLINE_VIEW_ID,
  type OutlineHub,
  type OutlineSide,
} from "@workshop/markdown/host";
import { OutlineHubImpl } from "./hub";

const MARKDOWN_VIEW_TYPE = "vscodian.markdown.editor";
const PDF_VIEW_TYPE = "vscodian.pdf.viewer";

/** The product whose editor is the active tab, if either. */
export function sideOfTab(input: unknown): OutlineSide | undefined {
  if (!(input instanceof vscode.TabInputCustom)) {
    return undefined;
  }
  if (input.viewType === MARKDOWN_VIEW_TYPE) {
    return "markdown";
  }
  return input.viewType === PDF_VIEW_TYPE ? "pdf" : undefined;
}

/** Creates the Outline view of the VSCodian container, synchronously at activation. */
export function createOutlineHub(): OutlineHub & { dispose(): void } {
  const groups = vscode.window.tabGroups;
  return new OutlineHubImpl({
    viewId: OUTLINE_VIEW_ID,
    createTree: (source) =>
      createWorkbenchTree(OUTLINE_VIEW_ID, source, {
        showCollapseAll: true,
        publishReady: true,
      }),
    activeSide: () => sideOfTab(groups.activeTabGroup.activeTab?.input),
    onDidChangeActiveSide: (listener) => {
      const tabs = groups.onDidChangeTabs(listener);
      const layout = groups.onDidChangeTabGroups(listener);
      return () => {
        tabs.dispose();
        layout.dispose();
      };
    },
    setSideContext: (side) => {
      void vscode.commands.executeCommand(
        "setContext",
        OUTLINE_SIDE_CONTEXT,
        side,
      );
    },
    execute: (command) => vscode.commands.executeCommand(command),
    waitingMessage: () =>
      t("Open a note or PDF in VSCodian to see its outline."),
  });
}
