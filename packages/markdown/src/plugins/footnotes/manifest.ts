import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "footnotes",
  title: "Footnotes",
  description: "Footnote references, definitions, previews and navigation.",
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
