import type { Plugin } from "@workshop/core";
import { contributionId } from "../../shared/setting-schema";
import type {} from "../editor/api";
import type {} from "../obsidianCompat/api";
import type {} from "../vault/api";
import { FilePropertiesPage } from "./file-page";

export const FILE_PROPERTIES_VIEW = contributionId("fileProperties");

/**
 * The window half of `properties`: the File Properties view, Obsidian's
 * sidebar property editor for the note in front. Registering loads nothing;
 * the page and every listener start when VS Code shows the view.
 */
export const filePropertiesViewHost: Plugin = {
  name: "properties",
  inject: {
    required: [
      "views",
      "activeEditor",
      "hostDocuments",
      "hostCommands",
      "clipboard",
      "navigation",
      "storage",
      "vaults",
    ],
    optional: ["obsidianCompat", "editors"],
  },
  apply(ctx) {
    let page: FilePropertiesPage | undefined;
    ctx.effect(() => () => page?.dispose());
    ctx.effect(() =>
      ctx.views.webviewView(FILE_PROPERTIES_VIEW, {
        resolve: (view) => {
          page?.dispose();
          page = new FilePropertiesPage(
            {
              activeEditor: ctx.activeEditor,
              hostDocuments: ctx.hostDocuments,
              hostCommands: ctx.hostCommands,
              clipboard: ctx.clipboard,
              navigation: ctx.navigation,
              storage: ctx.storage,
              vaults: ctx.vaults,
              logger: ctx.logger,
              obsidianCompat: ctx.obsidianCompat,
              editors: ctx.editors,
            },
            view,
          );
        },
      }),
    );
    ctx.effect(() =>
      ctx.hostCommands.register(contributionId("properties.showFile"), () =>
        ctx.hostCommands.execute(`${FILE_PROPERTIES_VIEW}.focus`),
      ),
    );
  },
};
