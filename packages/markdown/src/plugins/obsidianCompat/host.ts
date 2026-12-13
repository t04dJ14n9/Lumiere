import type { Context, Disposer, Plugin } from "@workshop/core";
import type { Configuration } from "../../shared/configuration";
import type {} from "../editor/api";
import { OVERRIDE_KEYS } from "./app-settings";
import { CORE_PLUGIN_OVERRIDE_KEYS } from "./core-plugin-settings";
import { ContainedConfigFiles } from "./config-files";
import { hasExplicitSetting } from "./precedence";
import { VaultConfigs } from "./vault-configs";

export const obsidianCompatHost: Plugin = {
  name: "obsidianCompat",
  inject: {
    required: ["settings", "workspace", "activeEditor", "vaults"],
    optional: ["editors"],
  },
  provides: ["obsidianCompat"],
  apply(ctx) {
    const configs = createConfigs(ctx);
    registerService(ctx, configs);
    registerOverrides(ctx, configs);
    registerConfigRefresh(ctx, configs);
    registerVaultPreparation(ctx, configs);
  },
};

function createConfigs(ctx: Context): VaultConfigs {
  const configuration = ctx.settings.effective;
  return new VaultConfigs({
    vaults: ctx.vaults,
    configFolder: (root) =>
      configuration.get("obsidianCompat.configFolder", ".obsidian", root) ??
      ".obsidian",
    files: (root, directory) => new ContainedConfigFiles(ctx, root, directory),
    warn: (message, error) => ctx.logger.warn(message, error),
    changed(change) {
      if (ctx.isLive) {
        ctx.emit("obsidianCompat/changed", change);
        configuration?.invalidate();
      }
    },
  });
}
function registerService(ctx: Context, configs: VaultConfigs): void {
  ctx.provide("obsidianCompat", configs);
  ctx.effect(() => () => configs.dispose());
}
function isEnabled(configuration: Configuration, resource: string): boolean {
  return (
    configuration.get("preset", "obsidian", resource) === "obsidian" &&
    configuration.get("plugins.obsidianCompat.enabled", true, resource)
  );
}
const SEEDED_KEYS: readonly string[] = [
  ...OVERRIDE_KEYS,
  ...CORE_PLUGIN_OVERRIDE_KEYS,
];
function registerOverrides(ctx: Context, configs: VaultConfigs): void {
  const configuration = ctx.settings.effective;
  if (!configuration) {
    return;
  }
  const failures = new Set<string>();
  ctx.effect(() =>
    configuration.register({
      get(key, resource) {
        if (
          !SEEDED_KEYS.includes(key) ||
          !isEnabled(configuration, resource) ||
          hasExplicitSetting(configuration.inspect(key, resource))
        ) {
          return undefined;
        }
        return configs.cachedOverrides(resource)[key];
      },
      async prepare(resource) {
        if (!isEnabled(configuration, resource)) {
          return;
        }
        try {
          await configs.prepare(resource);
        } catch (error) {
          // A bad compatibility profile must not prevent a Markdown editor opening.
          const failure = `${resource}: ${String(error)}`;
          if (!failures.has(failure)) {
            failures.add(failure);
            ctx.logger.warn(
              "Could not prepare Obsidian vault configuration.",
              error,
            );
          }
        }
      },
    }),
  );
}
function registerConfigRefresh(ctx: Context, configs: VaultConfigs): void {
  ctx.effect(() =>
    ctx.settings.onChange(() => {
      trackRefresh(ctx, configs.reconfigure());
    }),
  );
}
function registerVaultPreparation(ctx: Context, configs: VaultConfigs): void {
  // What this instance has prepared, so the warm-up does not repeat it: a
  // loose note's lookup lists up to 1,000 files beside it each time.
  const prepared = new Set<string>();
  const prepare = (uri: string) => {
    prepared.add(uri);
    trackRefresh(ctx, configs.prepare(uri));
  };
  ctx.on("editor/opened", (panel) => prepare(panel.document.uri));
  ctx.on("vault/resolved", (root) => prepare(`${root}/`));
  for (const vault of ctx.vaults.all()) {
    prepare(`${vault.index.root}/`);
  }
  // A setting can start this plugin after panels opened, whose `editor/opened`
  // is past; a panel reads its settings by document, so prepare each of them.
  for (const panel of ctx.editors?.all() ?? []) {
    prepare(panel.document.uri);
  }
  registerWarmUp(ctx, { prepare, isPrepared: (uri) => prepared.has(uri) });
}

/**
 * How long after start the active note's vault is prepared. The active tab can
 * be a Markdown file in VS Code's own text editor, restored at startup with no
 * Lumiere editor open, and resolving its vault starts the parser worker and
 * indexes the workspace. That work waits until the window has settled, and
 * covers only a note whose vault has a root marker (see `registerWarmUp`).
 */
export const WARM_UP_DELAY_MS = 3_000;

/**
 * Once the delay has passed, prepare the note that was active at start and the
 * one active now, and follow the active tab from then on, so a vault is warm by
 * the time a text tab is switched to Lumiere or `[[` is typed in it. Both are
 * needed: a Lumiere panel opened in another vault in the meantime would
 * otherwise leave the restored tab's vault never opened. Stopping the plugin
 * cancels the wait.
 *
 * Only a note whose vault has a root marker is warmed. Without one, its vault
 * is the whole workspace folder, and warming would index that folder for a tab
 * Lumiere never showed. A Lumiere panel still prepares such a note when it
 * opens (`registerVaultPreparation`).
 */
function registerWarmUp(
  ctx: Context,
  notes: { prepare(uri: string): void; isPrepared(uri: string): boolean },
): void {
  // A tab query, no I/O.
  const noteAtStart = ctx.activeEditor.note();
  // Each note is checked once: VS Code reports every tab event, and a note
  // without a marker must not be looked up again on each of them.
  const markerChecks = new Map<string, Promise<boolean>>();
  const hasMarker = (uri: string): Promise<boolean> => {
    let check = markerChecks.get(uri);
    if (!check) {
      check = ctx.vaults.hasRootMarker(uri);
      markerChecks.set(uri, check);
      check.catch(() => markerChecks.delete(uri));
    }
    return check;
  };
  // The check is asynchronous: a result that lands after the plugin stopped,
  // or after the note stopped being active, is dropped.
  const warm = (uri: string, stillWanted: () => boolean) => {
    if (notes.isPrepared(uri)) {
      return;
    }
    void hasMarker(uri).then(
      (marked) => {
        if (marked && ctx.isLive && stillWanted() && !notes.isPrepared(uri)) {
          notes.prepare(uri);
        }
      },
      () => undefined,
    );
  };
  // VS Code reports every tab opened, closed or moved, not only a change of the
  // active note, so a note already prepared is skipped, as the timer path skips it.
  const prepareActive = () => {
    const uri = ctx.activeEditor.note();
    if (uri) {
      warm(uri, () => ctx.activeEditor.note() === uri);
    }
  };
  ctx.effect(() => {
    let stopFollowing: Disposer | undefined;
    const timer = setTimeout(() => {
      for (const uri of new Set([noteAtStart, ctx.activeEditor.note()])) {
        if (uri) {
          warm(uri, () => true);
        }
      }
      stopFollowing = ctx.activeEditor.onNoteChanged(prepareActive);
    }, WARM_UP_DELAY_MS);
    return () => {
      clearTimeout(timer);
      void stopFollowing?.();
    };
  });
}

function trackRefresh(ctx: Context, work: Promise<void>): void {
  ctx.track(
    work.catch((error) => {
      if (ctx.isLive) {
        ctx.logger.warn("Could not load Obsidian vault configuration.", error);
      }
    }),
  );
}
