import type { Disposer } from "@workshop/core";

/** Serialized Obsidian types, distinct from editable UI kinds. */
export type WirePropertyType =
  | "text"
  | "number"
  | "checkbox"
  | "date"
  | "datetime"
  | "multitext"
  | "tags"
  | "aliases";
export type VaultConfigScope =
  { readonly vaultRoot: string } | { readonly documentUri: string };
export type PropertyTypes = Readonly<Record<string, WirePropertyType | string>>;
export type ObsidianOverrides = Readonly<Partial<Record<string, unknown>>>;
export interface VaultConfigChange {
  readonly vaultRoot: string;
}
/** The files in a vault's Obsidian config folder that Lumiere reads. */
export type ObsidianConfigFile =
  "types.json" | "app.json" | "templates.json" | "bookmarks.json";

export interface ObsidianCompat {
  /** Resolves the supplied identity before returning an immutable snapshot. */
  getPropertyTypes(scope: VaultConfigScope): Promise<PropertyTypes>;
  /** Rejects on hosts without atomic conditional writes; their registry is read-only. */
  setPropertyType(
    scope: VaultConfigScope,
    name: string,
    type: WirePropertyType | null,
  ): Promise<void>;
  /** Candidates; effective settings additionally honor explicit VS Code layers. */
  getObsidianOverrides(scope: VaultConfigScope): Promise<ObsidianOverrides>;
  onDidChangeVaultConfig(
    listener: (change: VaultConfigChange) => void,
  ): Disposer;
}

/**
 * Obsidian's own files in a vault's config folder (`.obsidian`, or the
 * `obsidianCompat.configFolder` setting). Paths stay inside that folder, and
 * a symbolic link there that leads out of it is refused. Nothing is read or
 * watched until a caller asks.
 */
export interface ObsidianConfigFiles {
  /** The file's text; undefined when it is missing. */
  read(
    vaultRoot: string,
    file: ObsidianConfigFile,
  ): Promise<string | undefined>;
  watch(
    vaultRoot: string,
    file: ObsidianConfigFile,
    changed: () => void,
  ): Disposer;
}

declare module "@workshop/core" {
  interface Services {
    obsidianCompat: ObsidianCompat;
    obsidianConfigFiles: ObsidianConfigFiles;
  }
  interface Events {
    /** @mode emit */ "obsidianCompat/changed": (
      change: VaultConfigChange,
    ) => void;
  }
}
