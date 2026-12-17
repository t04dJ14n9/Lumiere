import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "callouts",
  title: "Callouts",
  description: "Render callouts and remember their disclosure state per panel.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["webview"],
  capabilities: ["syntax", "rendering", "commands"],
  contributes: {
    menus: [
      {
        command: "insertCallout",
        location: "webview/context",
        submenu: "insert",
        when: "webviewSection == 'markdownContent'",
        group: "insert@4",
      },
    ],
    commands: [
      {
        id: "insertCallout",
        title: "Insert Callout",
        shortTitle: "Callout",
        editorCommand: "editor:insert-callout",
      },
    ],
  },
});
