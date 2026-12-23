import type { Context, Plugin } from "@workshop/core";
import type { PanelShell, WorkspaceStorage } from "../../shared/host";
import type {} from "../vault/api";
import type {} from "./api";
import { joinContained } from "../../shared/workspace-path";
import { PropertyTypeStore } from "./type-store";
import { VaultPropertyTypes } from "./vault-types";
import { PropertyCollapseStore } from "./collapse-store";
import {
  inferredPropertyTypes,
  vaultPropertyNames,
  vaultPropertyValues,
} from "./property-names";
import {
  samePropertyTypes,
  type PropertyTypes,
} from "../../markdown/properties/types";
import { protocol } from "./protocol";
import { loadVaultCssSnippets } from "./snippets";
import { t } from "@workshop/l10n";

interface PropertyStores {
  types: PropertyTypeStore;
  collapse: PropertyCollapseStore;
}
const stores = new WeakMap<WorkspaceStorage, PropertyStores>();

export const propertiesHost: Plugin<{ panel: PanelShell }> = {
  name: "properties",
  inject: {
    required: ["rpc", "storage", "vault", "dialogs"],
    optional: ["workspace", "settings", "obsidianCompat"],
  },
  apply(ctx, { panel }) {
    const preferences = sharedStores(ctx.storage);
    registerTypes(ctx, preferences.types);
    registerDisclosure(ctx, preferences.collapse, panel.document.uri);
    registerSnippets(ctx);
    registerInvalidYaml(ctx);
  },
};

/** One store per workspace storage, shared by every panel's properties. */
function sharedStores(storage: WorkspaceStorage): PropertyStores {
  let preferences = stores.get(storage);
  if (!preferences) {
    preferences = {
      types: new PropertyTypeStore(storage),
      collapse: new PropertyCollapseStore(storage),
    };
    stores.set(storage, preferences);
  }
  return preferences;
}

function registerTypes(ctx: Context, preferences: PropertyTypeStore): void {
  const scope = ctx.vault.root;
  const types = new VaultPropertyTypes(scope, preferences, ctx.obsidianCompat);
  const notify = () => {
    void types.read().then((current) => {
      if (ctx.isLive) {
        ctx.rpc.notify(protocol, "types", current);
      }
    });
  };
  ctx.effect(() => ctx.rpc.handle(protocol, "types", () => types.read()));
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "setType", ({ key, kind }) =>
      types.set(key, kind ?? null),
    ),
  );
  ctx.effect(() =>
    preferences.subscribe((root) => {
      if (root === scope) {
        notify();
      }
    }),
  );
  const compat = ctx.obsidianCompat;
  if (compat) {
    ctx.effect(() =>
      compat.onDidChangeVaultConfig((change) => {
        if (change.vaultRoot === scope) {
          notify();
        }
      }),
    );
  }
  registerPropertyNames(ctx, types);
}

/** Add property and Add alias refuse a note whose YAML is invalid; the user sees why. */
function registerInvalidYaml(ctx: Context): void {
  ctx.effect(() =>
    ctx.rpc.on(protocol, "invalidYaml", ({ command }) => {
      ctx.dialogs.error(
        command === "addAlias"
          ? t("Fix the properties source before adding an alias.")
          : t("Fix the properties source before adding a field."),
      );
    }),
  );
}

function registerPropertyNames(ctx: Context, types: VaultPropertyTypes): void {
  const frontmatters = () =>
    ctx.vault.files().map((file) => ctx.vault.metadata(file.path)?.frontmatter);
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "names", async () =>
      vaultPropertyNames(frontmatters(), await types.read()),
    ),
  );
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "values", ({ key }) =>
      vaultPropertyValues(frontmatters(), key),
    ),
  );
  registerInferredTypes(ctx, () => inferredPropertyTypes(frontmatters()));
}

/** Tell the editor again only when the vault's notes change what it was told. */
function registerInferredTypes(ctx: Context, read: () => PropertyTypes): void {
  let told: PropertyTypes | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  const tellIfChanged = () => {
    const next = read();
    if (told && !samePropertyTypes(told, next)) {
      told = next;
      ctx.rpc.notify(protocol, "inferred", next);
    }
  };
  // Typing changes the index often, and reading it scans every note.
  const schedule = () => {
    clearTimeout(pending);
    pending = setTimeout(tellIfChanged, 500);
  };
  ctx.effect(() => ctx.rpc.handle(protocol, "inferred", () => (told = read())));
  ctx.effect(() => ctx.vault.onDidChange(schedule));
  ctx.effect(() => ctx.vault.onDidResolve(schedule));
  ctx.effect(() => () => clearTimeout(pending));
}

function registerDisclosure(
  ctx: Context,
  disclosure: PropertyCollapseStore,
  note: string,
): void {
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "collapsed", () => disclosure.read(note)),
  );
  ctx.effect(() =>
    ctx.rpc.handle(protocol, "setCollapsed", async ({ collapsed }) => {
      await disclosure.set(note, collapsed);
      return disclosure.read(note);
    }),
  );
  // Other panels of the same note follow; other notes do not.
  ctx.effect(() =>
    disclosure.subscribe((changed, collapsed) => {
      if (changed === note) {
        ctx.rpc.notify(protocol, "collapsed", collapsed);
      }
    }),
  );
}

function resolveSnippetsConfigFolder(ctx: Context): string {
  return (
    ctx.settings?.effective.get(
      "obsidianCompat.configFolder",
      ".obsidian",
      ctx.vault.root,
    ) ?? ".obsidian"
  );
}

function registerSnippets(ctx: Context): void {
  const readSnippets = async (): Promise<string[]> => {
    if (!ctx.workspace) {
      return [];
    }
    const snippets = await loadVaultCssSnippets(
      ctx.workspace,
      ctx.vault.root,
      resolveSnippetsConfigFolder(ctx),
    );
    return [...snippets];
  };
  ctx.effect(() => ctx.rpc.handle(protocol, "snippets", readSnippets));
  if (!ctx.workspace) {
    return;
  }
  const configDir = joinContained(
    ctx.vault.root,
    resolveSnippetsConfigFolder(ctx),
  );
  if (!configDir) {
    return;
  }
  const notifySnippets = () => {
    void readSnippets()
      .then((snippets) => {
        if (ctx.isLive) {
          ctx.rpc.notify(protocol, "snippets", snippets);
        }
      })
      .catch(() => {
        // Ignore transient watch read failures.
      });
  };
  const appearanceUri = joinContained(configDir, "appearance.json");
  if (appearanceUri) {
    ctx.effect(() => ctx.workspace!.watch(appearanceUri, notifySnippets));
  }
  const snippetsDir = joinContained(configDir, "snippets");
  if (snippetsDir) {
    ctx.effect(() => ctx.workspace!.watch(snippetsDir, notifySnippets));
  }
}
