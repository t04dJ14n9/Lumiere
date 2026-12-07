import type { Disposer } from "@workshop/core";
import type { HostServices } from "../../shared/host";
import type { ObsidianConfigFile, ObsidianConfigFiles } from "./api";
import { resolveConfigDirectory } from "./config-dir";
import { ContainedConfigFiles } from "./config-files";

export interface ConfigReaderOptions {
  host: Pick<HostServices, "workspace">;
  /** The config folder's name for a vault, as the setting gives it. */
  configFolder(vaultRoot: string): string;
}

/**
 * Reads and watches one of Obsidian's files for a vault given by its root,
 * without resolving or indexing the vault: the config folder is looked up
 * again on each call, so a changed setting applies to the next one.
 */
export class ObsidianConfigReader implements ObsidianConfigFiles {
  constructor(private readonly options: ConfigReaderOptions) {}

  async read(
    vaultRoot: string,
    file: ObsidianConfigFile,
  ): Promise<string | undefined> {
    return this.contained(vaultRoot).read(file);
  }

  watch(
    vaultRoot: string,
    file: ObsidianConfigFile,
    changed: () => void,
  ): Disposer {
    return this.contained(vaultRoot).watch(file, changed);
  }

  private contained(vaultRoot: string): ContainedConfigFiles {
    return new ContainedConfigFiles(
      this.options.host,
      vaultRoot,
      resolveConfigDirectory(vaultRoot, this.options.configFolder(vaultRoot)),
    );
  }
}
