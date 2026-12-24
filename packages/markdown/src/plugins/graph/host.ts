import type { Plugin } from "@workshop/core";
import type {} from "../vault/api";
import { contributionId } from "../../shared/setting-schema";
import { registerLocalGraph } from "./local-session";
import { createGraphSession } from "./session";

/**
 * The vault graph panel, for one vault, and the Local graph pane, which
 * follows the active note.
 */
export const graphHost: Plugin = {
  name: "graph",
  inject: {
    required: [
      "settings",
      "vaults",
      "hostCommands",
      "views",
      "dialogs",
      "activeEditor",
      "inspectLayout",
      "navigation",
    ],
  },
  apply(ctx) {
    const session = createGraphSession(ctx);
    ctx.effect(() => () => session.dispose());
    ctx.effect(() =>
      ctx.hostCommands.register(contributionId("graph.open"), () => {
        void session.open().catch((error) => {
          ctx.logger.error("Vault graph open failed", error);
        });
      }),
    );
    ctx.effect(() =>
      ctx.hostCommands.register(contributionId("graph.chooseVault"), () => {
        void session.choose().catch((error) => {
          ctx.logger.error("Vault graph vault choice failed", error);
        });
      }),
    );
    registerLocalGraph(ctx);
    ctx.on("vault/changed", (root, change) => {
      if (change.type === "rename") {
        session.renameNote(root, change.oldPath, change.path);
      }
      session.schedule();
    });
    ctx.on("vault/resolved", () => session.schedule());
    ctx.effect(() =>
      ctx.settings.onChange(() => session.schedule({ force: true })),
    );
  },
};
