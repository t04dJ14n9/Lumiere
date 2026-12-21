import { defineManifest } from "../../shared/manifest";

const bridgeWhen = "vscodian.markdown.isCursorHost";

export default defineManifest({
  id: "cursorBridge",
  title: "Cursor Chat and Edit",
  description:
    "In Cursor, Cmd/Ctrl+L opens Chat and Cmd/Ctrl+K opens Edit on the Live Preview selection.",
  kind: "feature",
  defaultEnabled: true,
  surfaces: ["host", "webview"],
  capabilities: ["commands", "agentHandoff", "views", "statusBar"],
  needs: ["workbench"],
  contributes: {
    views: [
      {
        id: "cursorBridge.editPromptProbe",
        name: "·",
        scope: "workbench",
        when: "(editcontextbarcursor || editorHasPromptBar) && vscodian.markdown.editPromptArmed",
        visibility: "collapsed",
      },
    ],
    commands: [
      {
        id: "cursorBridge.chat",
        title: "Cursor Chat with Selection",
        key: "ctrl+l",
        mac: "cmd+l",
        when: bridgeWhen,
      },
      {
        id: "cursorBridge.edit",
        title: "Cursor Edit Selection",
        key: "ctrl+k",
        mac: "cmd+k",
        when: bridgeWhen,
      },
      {
        id: "cursorBridge.dismissEditMirror",
        title: "Return to VSCodian",
        palette: false,
        scope: "workbench",
        when: bridgeWhen,
      },
    ],
  },
});
