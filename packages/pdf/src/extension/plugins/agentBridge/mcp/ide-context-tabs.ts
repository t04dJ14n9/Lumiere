/** The VSCodian tabs (notes and PDFs) open in this window, for the IDE context. */
import * as vscode from "vscode";
import { KNOWN_VSCODIAN_VIEW_TYPES } from "@workshop/agents/ide-context";
import { displayPath } from "../../../workspace-files";

export interface VSCodianTab {
  kind: "note" | "pdf";
  /** Relative to its workspace folder, with `/` separators on every platform. */
  path: string;
  /** The tab its group shows (each editor group shows one). */
  visible: boolean;
  /** The tab the user is in: shown by the group that has the focus. */
  active: boolean;
  dirty: boolean;
}

const KINDS: Record<string, VSCodianTab["kind"]> = {
  "vscodian.markdown.editor": "note",
  "vscodian.pdf.viewer": "pdf",
};

/** The VSCodian editor a tab input is, as a custom editor of one of VSCodian's view types. */
function vscodianInput(
  input: unknown,
): { uri: vscode.Uri; kind: VSCodianTab["kind"] } | undefined {
  const { uri, viewType } = (input ?? {}) as {
    uri?: vscode.Uri;
    viewType?: string;
  };
  const known = KNOWN_VSCODIAN_VIEW_TYPES as readonly string[];
  if (!uri || !viewType || !known.includes(viewType)) {
    return undefined;
  }
  const kind = KINDS[viewType];
  return kind ? { uri, kind } : undefined;
}

/**
 * VSCodian's tabs in the window, at most `max`, and the kind of the one the
 * user is in. A tab whose file is outside the workspace folders is counted,
 * not listed: the list names workspace paths only.
 */
export function listVSCodianTabs(max: number): {
  tabs: VSCodianTab[];
  focus?: VSCodianTab["kind"];
  outside: number;
  /** Tabs left out for the cap. */
  cut: number;
} {
  const tabs: VSCodianTab[] = [];
  let focus: VSCodianTab["kind"] | undefined;
  let outside = 0;
  let cut = 0;
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = vscodianInput(tab.input);
      if (!input) {
        continue;
      }
      const active = group.isActive && tab.isActive;
      focus = active ? input.kind : focus;
      if (!vscode.workspace.getWorkspaceFolder(input.uri)) {
        outside++;
      } else if (tabs.length >= max) {
        cut++;
      } else {
        tabs.push({
          kind: input.kind,
          path: displayPath(input.uri),
          visible: tab.isActive,
          active,
          dirty: tab.isDirty,
        });
      }
    }
  }
  return { tabs, ...(focus ? { focus } : {}), outside, cut };
}
