import { defineManifest } from "../../shared/manifest";
import { Schema } from "@workshop/core";

/** Obsidian Editor → MathJax macros: control-sequence name → replacement. */
export const config = Schema.object({
  macros: Schema.record(Schema.string().max(4096))
    .default({})
    .description(
      "MathJax TeX macros (name → replacement), as in Obsidian’s MathJax macros setting. Use #1…#9 for arguments.",
    ),
}).default({ macros: {} });

export default defineManifest({
  id: "math",
  title: "Math",
  description: "Render TeX formulas with MathJax.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["syntax", "rendering", "commands"],
  config,
  contributes: {
    menus: [
      {
        command: "toggleInlineMath",
        location: "webview/context",
        submenu: "format",
        when: "webviewSection == 'markdownContent'",
        group: "formatting@6",
      },
      {
        command: "insertMathBlock",
        location: "webview/context",
        submenu: "insert",
        when: "webviewSection == 'markdownContent'",
        group: "insertBlock@2",
      },
    ],
    commands: [
      {
        id: "toggleInlineMath",
        title: "Toggle Inline Math",
        shortTitle: "Math",
        editorCommand: "editor:toggle-inline-math",
      },
      {
        id: "insertMathBlock",
        title: "Insert Math Block",
        shortTitle: "Math Block",
        editorCommand: "editor:insert-mathblock",
      },
    ],
  },
});
