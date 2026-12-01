import { Schema } from "@workshop/core";
import { defineProtocol } from "../../shared/rpc/protocol";
export const action = Schema.union([
  "save",
  "undo",
  "redo",
  "close",
  "saveClose",
  "openAsText",
  "toggleTextEditor",
  "quickOpen",
  // While an image or diagram inspector is open (webview/ui/inspector-layout.ts).
  "closeSideBar",
  "closeSecondarySideBar",
  "closePanel",
  "toggleSideBar",
  "toggleSecondarySideBar",
  "togglePanel",
  "toggleMaximizeEditorGroup",
]);
/** What reopens a part an inspector closed (webview/ui/inspector-layout.ts). */
export const layoutRestore = Schema.union([
  "toggleSideBar",
  "toggleSecondarySideBar",
  "togglePanel",
  "toggleMaximizeEditorGroup",
]);
export const protocol = defineProtocol("commands", {
  requests: {
    action: { params: Schema.object({ action }), result: Schema.boolean() },
    run: {
      params: Schema.object({ command: Schema.string().max(128) }),
      result: Schema.boolean(),
    },
  },
  notifications: {
    /**
     * What to reopen, in order, should the note close while an inspector
     * holds the window (Ctrl+W passes through it): the webview is gone then.
     */
    layoutPending: Schema.object({
      restore: Schema.array(layoutRestore).max(4),
    }),
  },
});
