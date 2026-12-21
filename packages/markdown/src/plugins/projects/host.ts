import type { Context, Disposer, Plugin } from "@workshop/core";
import type { TreeHandle } from "../../shared/host";
import { workspaceFolderOf } from "../../shared/workspace-path";
import type { VaultIndex } from "../vault/api";
import { OPEN_COMMAND, VIEW_ID } from "./manifest";
import { ProjectsTree } from "./tree";

/** Only a populated tree registers a provider, which publishes the view's ready key. */
export const projectsHost: Plugin = {
  name: "projects",
  inject: { required: ["vaults", "views", "workspace", "hostCommands"] },
  apply(ctx) {
    const source = new ProjectsTree();
    const refresh = connectView(ctx, source);
    ctx.effect(() =>
      ctx.hostCommands.register(OPEN_COMMAND, (id) => {
        const uri = source.target(id);
        if (uri) {
          return ctx.vaults.open(uri);
        }
      }),
    );
    ctx.on("vault/resolved", refresh);
    observeFolders(ctx, refresh);
  },
};

function connectView(ctx: Context, source: ProjectsTree) {
  let tree: TreeHandle | undefined;
  const listeners = new Map<VaultIndex, Disposer>();
  ctx.effect(() => () => {
    for (const stop of listeners.values()) {
      void stop();
    }
    listeners.clear();
    tree?.dispose();
  });
  return function refresh() {
    const folders = ctx.workspace.folders();
    const indexes = ctx.vaults
      .all()
      .map((vault) => vault.index)
      .filter(
        ({ root }) =>
          folders.includes(root) || workspaceFolderOf(folders, root),
      );
    if (!source.update(indexes)) {
      return;
    }
    // The window event discovers new vaults. Exclusions only notify the
    // index itself, even when an exclusion hides the last row.
    for (const [index, stop] of listeners) {
      if (!indexes.includes(index)) {
        listeners.delete(index);
        void stop();
      }
    }
    for (const index of indexes) {
      if (!listeners.has(index)) {
        listeners.set(index, index.onDidResolve(refresh));
      }
    }
    if (!source.roots().length) {
      tree?.dispose();
      tree = undefined;
    } else if (tree) {
      tree.refresh();
    } else {
      tree = ctx.views.tree(VIEW_ID, source, {
        publishReady: true,
        showCollapseAll: true,
      });
    }
  };
}

/** Discover vaults before a note opens without indexing ordinary code workspaces. */
function observeFolders(ctx: Context, refresh: () => void) {
  let subscriptions: Disposer[] = [];
  let stopped = false;
  const { workspace, vaults } = ctx;
  const discover = async (root: string) => {
    if (vaults.all().some((vault) => vault.index.root === root)) {
      return;
    }
    const found = await Promise.all(
      ["resources/moc.md", ".wiki/kb.yaml"].map((path) =>
        workspace.stat(`${root}/${path}`).then(
          (info) => !info.symbolicLink,
          () => false,
        ),
      ),
    );
    if (
      !found.some(Boolean) ||
      stopped ||
      !workspace.folders().includes(root)
    ) {
      return;
    }
    await vaults.forDocument(`${root}/`);
    if (!stopped) {
      refresh();
    }
  };
  const update = () => {
    subscriptions.forEach((stop) => void stop());
    subscriptions = workspace.folders().map((root) => {
      const probe = () =>
        void discover(root).catch((error) => {
          if (!stopped) {
            ctx.logger.warn("Project discovery failed", error);
          }
        });
      probe();
      return workspace.watch(`${root}/resources/moc.md`, probe);
    });
    refresh();
  };
  ctx.effect(() => () => {
    stopped = true;
    subscriptions.forEach((stop) => void stop());
  });
  if (workspace.onDidChangeFolders) {
    ctx.effect(() => workspace.onDidChangeFolders!(update));
  }
  update();
}
