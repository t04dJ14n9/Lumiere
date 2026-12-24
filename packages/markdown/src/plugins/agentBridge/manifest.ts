import { defineManifest } from "../../shared/manifest";
export default defineManifest({
  id: "agentBridge",
  title: "Copy Link for Agents",
  description:
    "Copy a link to a selection's saved source lines, with its text when short, for an agent.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["agentHandoff", "clipboard", "commands"],
  contributes: {
    menus: [
      {
        command: "copyLinkForAgent",
        location: "webview/context",
        when: "(webviewSection == 'markdownContent' || webviewSection == 'diagramInspector') && vscodian.markdown.hasSelection",
        // The diagram lightbox is a section of its own (shared/menu-context.ts).
        // Rank ahead of other webview/context items (matches PDF 0_agent@1).
        group: "0_agent@1",
      },
    ],
    commands: [
      {
        id: "copyLinkForAgent",
        title: "Copy Link for Agents",
        icon: "$(comment-discussion)",
        editorCommand: "copyLinkForAgent",
      },
    ],
  },
});
