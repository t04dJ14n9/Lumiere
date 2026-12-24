import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "pasteHtml",
  title: "Convert HTML paste",
  description:
    "Convert rich clipboard HTML into Markdown in notes and table cells.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["editing", "clipboard", "commands"],
  contributes: {
    commands: [
      {
        id: "pasteAsPlainText",
        title: "Paste as Plain Text",
        editorCommand: "editor:paste-plain-text",
        palette: false,
      },
    ],
    menus: [
      {
        command: "pasteAsPlainText",
        location: "webview/context",
        // With VS Code's Cut, Copy and Paste, and left out with them on a link.
        when: "webviewSection == 'markdownContent' && !vscodian.markdown.hidesCaretItems",
        group: "5_cutcopypaste@4",
      },
    ],
  },
});
