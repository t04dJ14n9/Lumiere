import type { Plugin } from "@workshop/core";
import type { ActiveEditor, Dialogs } from "../../shared/host";
import type { Vault, Vaults } from "../vault/api";
import { registerTagRename } from "./rename";
import { pickTag, pickTaggedNote } from "./search";
import {
  DISABLE_NESTED,
  ENABLE_NESTED,
  FIND_COMMAND,
  NESTED_CONTEXT,
  NESTED_SETTING,
  NEXT_SORT,
  SEARCH_COMMAND,
  SORT_COMMANDS,
  SORT_CONTEXTS,
  SORT_ORDERS,
  SORT_SETTING,
  TagsTree,
  VIEW_ID,
  vaultTags,
  parseSortOrder,
  type TagSortOrder,
} from "./tree";
import { t } from "@workshop/l10n";

/** Refreshes wait for a burst of file events to end. */
const REFRESH_DELAY_MS = 300;

type TagsViewCtx = Parameters<NonNullable<Plugin["apply"]>>[0];

function wireTagRefresh(
  ctx: TagsViewCtx,
  source: TagsTree,
  tree: ReturnType<TagsViewCtx["views"]["tree"]>,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async () => {
    const vault = await currentVault(ctx.activeEditor, ctx.vaults);
    const isRebuilt = source.update(vault?.index, {
      sort: parseSortOrder(ctx.settings.get(SORT_SETTING, "frequency")),
      nested: Boolean(ctx.settings.get(NESTED_SETTING, true)),
    });
    tree.setMessage(message(vault, source.isEmpty));
    if (isRebuilt) {
      tree.refresh();
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    if (tree.visible) {
      timer = setTimeout(() => void refresh(), REFRESH_DELAY_MS);
    }
  };
  ctx.effect(() => () => clearTimeout(timer));
  ctx.effect(() => ctx.activeEditor.onNoteChanged(schedule));
  ctx.effect(() => ctx.settings.onChange(schedule));
  ctx.effect(() =>
    tree.onVisibilityChanged((visible) => visible && void refresh()),
  );
  ctx.on("vault/resolved", schedule);
  // A file deleted or renamed can leave nothing to parse, and so no
  // `vault/resolved`.
  ctx.on("vault/changed", (_root, change) => {
    if (change.type !== "modify") {
      schedule();
    }
  });
  ctx.effect(() =>
    ctx.hostCommands.register(SEARCH_COMMAND, (root, tag) =>
      searchTag(ctx.dialogs, ctx.vaults, String(root), String(tag)),
    ),
  );
  return { refresh, schedule };
}

/**
 * Find Tag…: pick one of the vault's tags by typing part of it, then a note
 * that uses it, as a click on the tag's row does.
 */
function wireTagFind(ctx: TagsViewCtx) {
  const { activeEditor, dialogs, vaults } = ctx;
  ctx.effect(() =>
    ctx.hostCommands.register(FIND_COMMAND, async () => {
      const vault = await currentVault(activeEditor, vaults);
      if (!vault) {
        dialogs.inform(t("Open a note or a folder to see its tags."));
        return;
      }
      // The first lookup of a vault starts its indexing.
      if (vaultTags(vault.index).length === 0) {
        await vault.settled();
      }
      const tag = await pickTag(dialogs, vault.index);
      if (tag !== undefined) {
        await searchTag(dialogs, vaults, vault.index.root, tag);
      }
    }),
  );
}

function wireTagViewMenus(ctx: TagsViewCtx, schedule: () => void) {
  const setSort = async (sort: TagSortOrder) => {
    await ctx.settings.access.update(SORT_SETTING, sort);
    await syncTagViewContext(ctx);
    schedule();
  };
  const setNested = async (nested: boolean) => {
    await ctx.settings.access.update(NESTED_SETTING, nested);
    await syncTagViewContext(ctx);
    schedule();
  };
  for (const order of SORT_ORDERS) {
    ctx.effect(() =>
      ctx.hostCommands.register(SORT_COMMANDS[order], () =>
        setSort(NEXT_SORT[order]),
      ),
    );
  }
  ctx.effect(() =>
    ctx.hostCommands.register(ENABLE_NESTED, () => setNested(true)),
  );
  ctx.effect(() =>
    ctx.hostCommands.register(DISABLE_NESTED, () => setNested(false)),
  );
  const syncContext = () => {
    void syncTagViewContext(ctx).catch((error) =>
      ctx.logger.warn("Tags view context failed", error),
    );
  };
  ctx.effect(() => ctx.settings.onChange(syncContext));
  // Captured while live: the reset runs after the context is disposed.
  const commands = ctx.hostCommands;
  ctx.effect(() => () => {
    void (async () => {
      for (const key of [...Object.values(SORT_CONTEXTS), NESTED_CONTEXT]) {
        await commands.execute("setContext", key, undefined);
      }
    })().catch(() => undefined);
  });
  syncContext();
}

/**
 * The window half of `tags`: the VSCodian side bar's Tags view for the active note's
 * vault (or the workspace's when no note is open). The editor half in
 * `host.ts` runs per panel; both follow the same enabled setting.
 */
export const tagsViewHost: Plugin = {
  name: "tags",
  inject: {
    required: [
      "settings",
      "vaults",
      "hostCommands",
      "views",
      "activeEditor",
      "dialogs",
      "hostDocuments",
      "workspace",
    ],
  },
  apply(ctx) {
    const source = new TagsTree();
    const tree = ctx.views.tree(VIEW_ID, source, { publishReady: true });
    ctx.effect(() => () => tree.dispose());
    const { refresh, schedule } = wireTagRefresh(ctx, source, tree);
    wireTagViewMenus(ctx, schedule);
    wireTagFind(ctx);
    ctx.effect(
      () =>
        tree.onExpansionChanged((node, isExpanded) =>
          source.setExpanded(node, isExpanded),
        ) ?? (() => {}),
    );
    registerTagRename(ctx, {
      source,
      selected: () => tree.selected,
      reveal: async (root, tag) => {
        await refresh();
        const node = source.find(tag, root);
        // Only where the row ends up: a failure here is not a failed rename.
        if (node) {
          await tree
            .reveal(node, { select: true, focus: false })
            .catch((error) => ctx.logger.warn("Tag reveal failed", error));
        }
      },
    });
    // A hidden view reads the tags when first shown (`wireTagRefresh`).
    if (tree.visible) {
      void refresh();
    }
  },
};

async function currentVault(
  activeEditor: ActiveEditor,
  vaults: Vaults,
): Promise<Vault | undefined> {
  const active = activeEditor.note();
  const located = active ? await vaults.locate(active) : undefined;
  return located?.vault ?? (await vaults.forWorkspace());
}

function message(vault: Vault | undefined, isEmpty: boolean) {
  if (!vault) {
    return t("Open a note or a folder to see its tags.");
  }
  return isEmpty ? t("No tags in this vault yet.") : undefined;
}

/** Clicking a tag: choose a note that uses it, then open that note. */
async function searchTag(
  dialogs: Dialogs,
  vaults: Vaults,
  root: string,
  tag: string,
): Promise<void> {
  const vault = vaults.all().find((item) => item.index.root === root);
  const file = vault && (await pickTaggedNote(dialogs, vault.index, tag));
  if (file) {
    await vaults.open(file.uri);
  }
}

async function syncTagViewContext(ctx: {
  settings: { get(key: string, fallback: unknown): unknown };
  hostCommands: {
    execute(command: string, ...args: unknown[]): Promise<unknown>;
  };
}): Promise<void> {
  const order = parseSortOrder(ctx.settings.get(SORT_SETTING, "frequency"));
  for (const candidate of SORT_ORDERS) {
    await ctx.hostCommands.execute(
      "setContext",
      SORT_CONTEXTS[candidate],
      candidate === order,
    );
  }
  const nested = Boolean(ctx.settings.get(NESTED_SETTING, true));
  await ctx.hostCommands.execute("setContext", NESTED_CONTEXT, nested);
}
