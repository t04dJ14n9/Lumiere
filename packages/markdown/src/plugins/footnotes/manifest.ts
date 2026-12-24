import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "footnotes",
  title: "Footnotes",
  description:
    "Show footnote references as numbers, preview a footnote on hover and jump to its definition.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["syntax", "rendering", "navigation", "commands"],
  contributes: {
    menus: [
      {
        command: "insertFootnote",
        location: "webview/context",
        submenu: "insert",
        when: "webviewSection == 'markdownContent'",
        group: "insert@2",
      },
    ],
    commands: [
      {
        id: "insertFootnote",
        title: "Insert Footnote",
        shortTitle: "Footnote",
        editorCommand: "editor:insert-footnote",
      },
    ],
  },
});
