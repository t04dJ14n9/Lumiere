import * as vscode from "vscode";
import {
  associatedWith,
  isReclaimableNote,
  reclaimEnabled,
  type TabKind,
} from "./reclaim-policy";
import { MARKDOWN_EDITOR } from "../shared/editor-provider";
import { isMarkdownAbsentOnDisk } from "./markdown-absent-on-disk";
import { hasNativeOptOut } from "./reclaim-opt-out";

const { viewType } = MARKDOWN_EDITOR;

export function reclaimContext(uri: string, after: TabKind = "text") {
  const target = vscode.Uri.parse(uri);
  const editor = vscode.workspace.getConfiguration("vscodian.markdown", target);
  const mode = editor.get<"auto" | "on" | "off">(
    "editor.reclaimTextEditor",
    "auto",
  );
  return {
    enabled: reclaimEnabled({ mode, appName: vscode.env.appName }),
    turnedOff: mode === "off",
    reclaimInPlace: editor.get("editor.reclaimInPlaceTextEditor", false),
    isNote: (value: string) =>
      isReclaimableNote(value) && !isMarkdownAbsentOnDisk(value),
    associated: (value: string) =>
      associatedWith(
        vscode.workspace
          .getConfiguration("workbench", target)
          .get("editorAssociations"),
        value,
        viewType,
        { markdownIsDefault: MARKDOWN_EDITOR.priority === "default" },
      ),
    bypassed: (value: string) => hasNativeOptOut(value, after),
  };
}
