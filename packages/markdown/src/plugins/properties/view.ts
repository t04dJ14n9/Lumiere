import type { Plugin } from "@workshop/core";
import { PROPERTY_SORT_ORDERS } from "../../markdown/properties/census";
import type { TreeNode } from "../../shared/host";
import type {} from "../obsidianCompat/api";
import type { Vault } from "../vault/api";
import { t } from "@workshop/l10n";
import { sharedStores } from "./host";
import { renamePropertyInVault } from "./rename-in-vault";
import { VaultPropertyTypes } from "./vault-types";
import {
  LIST_NOTES_COMMAND,
  NEXT_SORT,
  RENAME_COMMAND,
  SHOW_COMMAND,
  SORT_COMMANDS,
  SORT_CONTEXTS,
  SORT_SETTING,
  VIEW_ID,
  parsePropertyRowId,
  parseSortOrder,
} from "./view-ids";
import { pickPropertyNote } from "./view-notes";
import { AllPropertiesView } from "./view-refresh";
import { AllPropertiesTree } from "./view-tree";

type ViewCtx = Parameters<NonNullable<Plugin["apply"]>>[0];

/**
 * The window half of `properties`: Obsidian's All Properties view in the
 * Lumiere container, for the active note's vault (or the workspace's when no
 * note is open). It starts with the extension, so its commands work before
 * any Lumiere editor opens, but reads nothing until the view is shown.
 */
export const propertiesViewHost: Plugin = {
  name: "properties",
  inject: {
    required: [
      "settings",
      "vaults",
      "hostCommands",
      "hostDocuments",
      "views",
      "activeEditor",
      "dialogs",
      "storage",
    ],
    optional: ["obsidianCompat"],
  },
  apply(ctx) {
    const tree = new AllPropertiesTree();
    const handle = ctx.views.tree(VIEW_ID, tree);
    ctx.effect(() => () => handle.dispose());
    // Taken now: a refresh still running when the plugin restarts (a service
    // such as obsidianCompat arriving) must not read a stopped context.
    const typesOf = vaultTypes(ctx);
    const { settings } = ctx;
    const view = new AllPropertiesView(
      {
        activeEditor: ctx.activeEditor,
        vaults: ctx.vaults,
        types: (root) => typesOf(root).read(),
        sort: () => parseSortOrder(settings.get(SORT_SETTING, "frequency")),
      },
      tree,
      handle,
    );
    ctx.effect(() => () => view.dispose());
    wireRefresh(ctx, view, handle);
    wireTypeChanges(ctx, view);
    wireSortMenu(ctx, view);
    wireRowCommands(ctx, { view, tree, typesOf });
    ctx.effect(() =>
      ctx.hostCommands.register(SHOW_COMMAND, () =>
        ctx.hostCommands.execute(`${VIEW_ID}.focus`),
      ),
    );
    // A collapsed view builds nothing: the census is built when it is first
    // shown, so a vault's properties are not gathered for a view nobody opened.
    if (handle.visible) {
      void view.refresh();
    }
  },
};

/** A vault's property types, over the store the note panels share. */
function vaultTypes(ctx: ViewCtx): (root: string) => VaultPropertyTypes {
  const store = sharedStores(ctx.storage).types;
  const compat = ctx.obsidianCompat;
  return (root) => new VaultPropertyTypes(root, store, compat);
}

function wireRefresh(
  ctx: ViewCtx,
  view: AllPropertiesView,
  handle: {
    onVisibilityChanged(listener: (visible: boolean) => void): () => void;
  },
): void {
  ctx.effect(() =>
    handle.onVisibilityChanged((visible) => {
      if (visible) {
        void view.refresh();
      } else {
        view.hide();
      }
    }),
  );
  ctx.effect(() => ctx.activeEditor.onNoteChanged(() => view.activeChanged()));
  ctx.on("vault/resolved", (root) => view.resolved(root));
}

function wireTypeChanges(ctx: ViewCtx, view: AllPropertiesView): void {
  ctx.effect(() =>
    sharedStores(ctx.storage).types.subscribe(
      (root) => void view.typesChanged(root),
    ),
  );
  const compat = ctx.obsidianCompat;
  if (compat) {
    ctx.effect(() =>
      compat.onDidChangeVaultConfig(
        (change) => void view.typesChanged(change.vaultRoot),
      ),
    );
  }
}

function wireSortMenu(ctx: ViewCtx, view: AllPropertiesView): void {
  const { settings, hostCommands, logger } = ctx;
  const syncContext = async () => {
    const order = parseSortOrder(settings.get(SORT_SETTING, "frequency"));
    for (const candidate of PROPERTY_SORT_ORDERS) {
      await hostCommands.execute(
        "setContext",
        SORT_CONTEXTS[candidate],
        candidate === order,
      );
    }
  };
  const syncContextLogged = () => {
    void syncContext().catch((error) =>
      logger.warn("All Properties view context failed", error),
    );
  };
  for (const order of PROPERTY_SORT_ORDERS) {
    ctx.effect(() =>
      hostCommands.register(SORT_COMMANDS[order], async () => {
        await settings.access.update(SORT_SETTING, NEXT_SORT[order]);
        await syncContext();
        view.render();
      }),
    );
  }
  ctx.effect(() =>
    settings.onChange(() => {
      view.render();
      syncContextLogged();
    }),
  );
  ctx.effect(() => () => {
    void (async () => {
      for (const key of Object.values(SORT_CONTEXTS)) {
        await hostCommands.execute("setContext", key, undefined);
      }
    })().catch(() => undefined);
  });
  syncContextLogged();
}

interface RowServices {
  view: AllPropertiesView;
  tree: AllPropertiesTree;
  typesOf: (root: string) => VaultPropertyTypes;
}

/** A row's click lists its notes; its context menu renames it across the vault. */
function wireRowCommands(ctx: ViewCtx, services: RowServices): void {
  const { view, tree } = services;
  const vaultOf = (root: string) =>
    ctx.vaults.all().find((vault) => vault.index.root === root);
  const nameOf = (root: string, key: string) =>
    (root === view.root && tree.row(key)?.name) || key;
  ctx.effect(() =>
    ctx.hostCommands.register(LIST_NOTES_COMMAND, async (root, key) => {
      const vault = vaultOf(String(root));
      const row = { key: String(key), name: nameOf(String(root), String(key)) };
      const file =
        vault && (await pickPropertyNote(ctx.dialogs, vault.index, row));
      if (file) {
        await ctx.vaults.open(file.uri);
      }
    }),
  );
  wireRename(ctx, services, (node) => {
    const ref = parsePropertyRowId((node as TreeNode | undefined)?.id);
    const vault = ref && vaultOf(ref.root);
    return ref && vault
      ? { vault, property: { key: ref.key, name: nameOf(ref.root, ref.key) } }
      : undefined;
  });
}

/** Rename Property…, one rename at a time, with the view's refreshes held. */
function wireRename(
  ctx: ViewCtx,
  { view, typesOf }: RowServices,
  target: (
    node: unknown,
  ) => { vault: Vault; property: { key: string; name: string } } | undefined,
): void {
  const { logger } = ctx;
  let renaming: Promise<void> | undefined;
  ctx.effect(() =>
    ctx.hostCommands.register(RENAME_COMMAND, async (node) => {
      const found = target(node);
      if (!found) {
        return;
      }
      if (renaming) {
        ctx.dialogs.inform(t("A property is already being renamed."));
        return;
      }
      renaming = view.hold(() =>
        renamePropertyInVault(
          {
            dialogs: ctx.dialogs,
            hostDocuments: ctx.hostDocuments,
            moveType: (root, from, to) =>
              typesOf(root)
                .move(from, to)
                .catch((error) =>
                  logger.warn("Moving a property's type failed", error),
                ),
          },
          found.vault,
          found.property,
        ),
      );
      try {
        await renaming;
      } finally {
        renaming = undefined;
      }
    }),
  );
}
