import type { Context, Plugin } from "@workshop/core";
import type { TreeHandle } from "../../shared/host";
import type {} from "../obsidianCompat/api";
import type {} from "../vault/api";
import { BookmarksFormatError } from "../../markdown/bookmarks/model";
import { BookmarksFile, type BookmarksState } from "./file";
import { openBookmark } from "./open";
import {
  BookmarksTree,
  OPEN_COMMAND,
  VIEW_ID,
  type BookmarkTarget,
} from "./tree";
import { t } from "@workshop/l10n";

const CONFIG_FOLDER = "obsidianCompat.configFolder";

/**
 * The Bookmarks view: the bookmarks Obsidian keeps in the vault's
 * `bookmarks.json`, for the active note's vault (the first workspace
 * folder's when no note is open). Starting it reads nothing: the vault root
 * is looked up, the file watched and read only when the view is first
 * expanded, and no vault is indexed for it.
 */
export const bookmarksHost: Plugin = {
  name: "bookmarks",
  inject: {
    required: [
      "views",
      "hostCommands",
      "activeEditor",
      "dialogs",
      "navigation",
      "workspace",
      "settings",
      "vaults",
      "obsidianConfigFiles",
    ],
  },
  apply(ctx) {
    const view = createView(ctx);
    registerOpen(ctx, view);
    followActiveVault(ctx, view);
    followConfigFolder(ctx, view);
  },
};

interface BookmarksView {
  readonly file: BookmarksFile;
  readonly source: BookmarksTree;
  readonly tree: TreeHandle;
  /** The config folder of the vault last looked up. */
  folder: string | undefined;
  /** Whether VS Code has asked for the rows: only then does a tab switch matter. */
  isAsked: boolean;
}

function createView(ctx: Context): BookmarksView {
  const refresh = () => {
    source.clearMissing();
    tree.refresh();
  };
  const file = new BookmarksFile(ctx.obsidianConfigFiles, refresh);
  // A tab switch during a lookup starts another; only the latest is shown.
  let lookups = 0;
  const source = new BookmarksTree(async () => {
    view.isAsked = true;
    const lookup = ++lookups;
    const root = await bookmarksRoot(ctx);
    if (lookup !== lookups) {
      return file.state;
    }
    if (root !== file.state.root) {
      source.clearMissing();
    }
    view.folder = configFolder(ctx, root);
    await file.show(root);
    tree.setMessage(message(file.state));
    return file.state;
  });
  const tree = ctx.views.tree(VIEW_ID, source, { showCollapseAll: true });
  const view: BookmarksView = {
    file,
    source,
    tree,
    folder: undefined,
    isAsked: false,
  };
  ctx.effect(() => () => {
    tree.dispose();
    file.dispose();
  });
  return view;
}

function registerOpen(ctx: Context, view: BookmarksView): void {
  ctx.effect(() =>
    ctx.hostCommands.register(OPEN_COMMAND, async (target) => {
      if (!isTarget(target)) {
        return;
      }
      try {
        if ((await openBookmark(ctx, target)) === "missing") {
          view.source.markMissing(target.id);
          view.tree.refresh();
          ctx.dialogs.error(t("{0} no longer exists.", target.path ?? ""));
        }
      } catch (error) {
        ctx.logger.warn("Could not open a bookmark", error);
        ctx.dialogs.error(
          t("Could not open the bookmark: {0}", messageOf(error)),
        );
      }
    }),
  );
}

/** A note in another vault comes to the front: show that vault's bookmarks. */
function followActiveVault(ctx: Context, view: BookmarksView): void {
  ctx.effect(() =>
    ctx.activeEditor.onNoteChanged(() => {
      if (!view.isAsked) {
        return;
      }
      void bookmarksRoot(ctx)
        .then((root) => {
          if (ctx.isLive && root !== view.file.state.root) {
            view.tree.refresh();
          }
        })
        .catch((error) => ctx.logger.warn("Bookmarks vault lookup", error));
    }),
  );
}

/** Another config folder holds another `bookmarks.json`. */
function followConfigFolder(ctx: Context, view: BookmarksView): void {
  ctx.effect(() =>
    ctx.settings.onChange(() => {
      const { file } = view;
      if (!view.isAsked || configFolder(ctx, file.state.root) === view.folder) {
        return;
      }
      void file
        .reload()
        .then(() => ctx.isLive && view.tree.refresh())
        .catch((error) => ctx.logger.warn("Bookmarks reload", error));
    }),
  );
}

/** The active note's vault, else the first workspace folder's; no indexing. */
async function bookmarksRoot(ctx: Context): Promise<string | undefined> {
  const active = ctx.activeEditor.note() ?? ctx.activeEditor.pdf();
  const fromActive = active ? await ctx.vaults.rootOf(active) : undefined;
  if (fromActive !== undefined) {
    return fromActive;
  }
  const folder = ctx.workspace.folders()[0];
  return folder === undefined
    ? undefined
    : ctx.vaults.rootOf(`${folder.replace(/\/+$/, "")}/`);
}

function configFolder(ctx: Context, root: string | undefined): string {
  return (
    ctx.settings.effective.get(CONFIG_FOLDER, ".obsidian", root) ?? ".obsidian"
  );
}

function message(state: BookmarksState): string | undefined {
  if (state.root === undefined) {
    return t("Open a note or a folder to see its vault's bookmarks.");
  }
  if (state.problem !== undefined) {
    return t(
      "Could not read bookmarks.json: {0}. The bookmarks shown are the last ones read.",
      state.problem instanceof BookmarksFormatError
        ? t("it has no list of items")
        : messageOf(state.problem),
    );
  }
  return state.items.length === 0
    ? t("This vault has no bookmarks yet.")
    : undefined;
}

function isTarget(value: unknown): value is BookmarkTarget {
  if (!value || typeof value !== "object") {
    return false;
  }
  const target = value as Partial<BookmarkTarget>;
  return (
    typeof target.id === "string" &&
    typeof target.root === "string" &&
    typeof target.kind === "string" &&
    typeof target.type === "string"
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
