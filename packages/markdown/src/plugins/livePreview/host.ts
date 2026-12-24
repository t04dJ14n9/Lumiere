import type { Plugin } from "@workshop/core";
import { contributionId } from "../../shared/setting-schema";
import type { EditorPanel } from "../editor/api";
import { protocol } from "../commands/protocol";
import { protocol as editorProtocol } from "../editor/protocol";
import { registerModeStatus } from "./mode-status";
export const livePreviewHost: Plugin = {
  name: "livePreview",
  inject: {
    required: ["hostCommands", "editors"],
    optional: ["views"],
  },
  apply(ctx) {
    ctx.effect(() =>
      ctx.hostCommands.register(
        contributionId("toggleSourceMode"),
        async () => {
          const panel = ctx.editors.active();
          // Source mode is VS Code's text editor: the same switch as Toggle
          // Text Editor. A note already in VSCodian's Source mode (the default
          // mode setting) goes back to Live Preview.
          if ((await modeOf(panel)) !== "source") {
            return ctx.hostCommands.execute(contributionId("toggleTextEditor"));
          }
          return panel?.rpc.call(protocol, "run", {
            command: "editor:toggle-source",
          });
        },
      ),
    );
    registerModeStatus(ctx);
  },
};

/** The panel's mode; undefined when there is none or it cannot answer yet. */
async function modeOf(
  panel: EditorPanel | undefined,
): Promise<string | undefined> {
  try {
    return (await panel?.rpc.call(editorProtocol, "captureView", {}))?.mode;
  } catch {
    return undefined;
  }
}
