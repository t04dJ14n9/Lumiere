import { t } from "@workshop/l10n";
import type { HostServices } from "../../shared/host";
import type { FileVersion, WorkspaceFiles } from "../../shared/workspace-files";
import { joinContained } from "../../shared/workspace-path";
import type {
  ConfigUpdateOptions,
  ObsidianConfigFile,
  ObsidianConfigFiles,
} from "./api";
import { resolveConfigDirectory } from "./config-dir";
import { ContainedConfigFiles } from "./config-files";

export interface ConfigWriterOptions {
  host: Pick<HostServices, "workspace">;
  /** The config folder's name for a vault, as the setting gives it. */
  configFolder(vaultRoot: string): string;
  warn(message: string, error: unknown): void;
}

interface Location {
  readonly vaultRoot: string;
  readonly folder: string;
  readonly directory: string;
  readonly file: ObsidianConfigFile;
  readonly target: string;
}

type Mutate = (current: unknown) => object;
interface Change {
  readonly before: FileVersion | undefined;
  /** The text `mutate` was applied to; undefined when the file was missing. */
  readonly source: string | undefined;
  readonly text: string;
}
type ReplaceableFiles = WorkspaceFiles &
  Required<Pick<WorkspaceFiles, "version" | "replace">>;

/** Two looks at one file in a row: one external write between them is retried. */
const ATTEMPTS = 2;

/**
 * Read-modify-write of Obsidian's JSON files. What it cannot rule out is a
 * write by another program between the last look at the file and the rename
 * a moment later; a running Obsidian that saves from memory afterwards also
 * replaces the change.
 */
export class ObsidianConfigWriter implements ObsidianConfigFiles {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly options: ConfigWriterOptions) {}

  async read(
    vaultRoot: string,
    file: ObsidianConfigFile,
  ): Promise<string | undefined> {
    const location = this.locate(vaultRoot, file);
    await this.authorize(vaultRoot, location.directory);
    if (!(await this.files(file).version(location.directory))) {
      return undefined;
    }
    await this.authorize(location.directory, location.target);
    return this.contained(location).read(file);
  }

  watch(vaultRoot: string, file: ObsidianConfigFile, changed: () => void) {
    const location = this.locate(vaultRoot, file);
    return this.contained(location).watch(file, changed);
  }

  update(
    vaultRoot: string,
    file: ObsidianConfigFile,
    mutate: Mutate,
    options: ConfigUpdateOptions = {},
  ): Promise<object> {
    const location = this.locate(vaultRoot, file);
    const previous = this.queues.get(location.target) ?? Promise.resolve();
    const result = previous.then(() =>
      this.write(location, mutate, options.create === true),
    );
    const settled = result.then(
      () => {},
      () => {},
    );
    this.queues.set(location.target, settled);
    void settled.then(() => {
      if (this.queues.get(location.target) === settled) {
        this.queues.delete(location.target);
      }
    });
    return result;
  }

  private async write(
    location: Location,
    mutate: Mutate,
    create: boolean,
  ): Promise<object> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const outcome = await this.attempt(location, mutate, create);
      if (outcome.isWritten) {
        return outcome.value;
      }
    }
    throw new Error(
      t(
        "{0} changed on disk while Lumiere was saving it, so it was not changed. Try again.",
        location.file,
      ),
    );
  }

  /** One read and conditional replace; not written when the file moved on. */
  private async attempt(
    location: Location,
    mutate: Mutate,
    create: boolean,
  ): Promise<{ isWritten: boolean; value: object }> {
    const files = this.files(location.file);
    await this.authorize(location.vaultRoot, location.directory);
    const before = await files.version(location.target);
    if (!before) {
      await this.ensureDirectory(location, create);
    }
    await this.authorize(location.directory, location.target);
    if (before?.symbolicLink) {
      throw new Error(
        t(
          "{0} is a symbolic link, so Lumiere did not change it.",
          location.file,
        ),
      );
    }
    const source = before
      ? await this.contained(location).read(location.file)
      : undefined;
    const value = mutate(parse(source, location.file));
    const isWritten = await this.replaceIfUnchanged(location, {
      before,
      source,
      text: serialize(value),
    });
    return { isWritten, value };
  }

  private async replaceIfUnchanged(
    location: Location,
    change: Change,
  ): Promise<boolean> {
    const files = this.files(location.file);
    const temp = await this.tempPath(location);
    let isReplaced = false;
    try {
      await files.writeText(temp, change.text);
      if (!(await this.isUnchanged(location, change))) {
        return false;
      }
      await files.replace(temp, location.target);
      isReplaced = true;
      return true;
    } finally {
      if (!isReplaced) {
        await files.remove(temp).catch((error: unknown) => {
          this.options.warn(`Could not remove ${temp}.`, error);
        });
      }
    }
  }

  /**
   * Coarse timestamps (FAT, some network disks) can leave an edit of the same
   * length with the same mtime, so the text is compared too.
   */
  private async isUnchanged(
    location: Location,
    change: Change,
  ): Promise<boolean> {
    const after = await this.files(location.file).version(location.target);
    if (!isSameVersion(change.before, after)) {
      return false;
    }
    return (
      !after ||
      (await this.contained(location).read(location.file)) === change.source
    );
  }

  /**
   * A new file beside the target, so the rename stays on one disk. Written
   * with `writeText`, not `createText`: VS Code's create is a workspace edit,
   * an undoable file operation, so every update would add one.
   */
  private async tempPath(location: Location): Promise<string> {
    const name = `.${location.file}.${Math.random().toString(36).slice(2, 10)}.tmp`;
    const temp = joinContained(location.directory, name);
    if (!temp) {
      throw new Error("Invalid Obsidian configuration path.");
    }
    await this.authorize(location.directory, temp);
    return temp;
  }

  private async ensureDirectory(
    location: Location,
    create: boolean,
  ): Promise<void> {
    const files = this.files(location.file);
    if (await files.version(location.directory)) {
      return;
    }
    if (!create) {
      throw new Error(
        t(
          "This vault has no {0} folder, so {1} was not changed.",
          location.folder,
          location.file,
        ),
      );
    }
    await files.mkdir(location.directory);
  }

  private locate(vaultRoot: string, file: ObsidianConfigFile): Location {
    const folder = this.options.configFolder(vaultRoot);
    const directory = resolveConfigDirectory(vaultRoot, folder);
    const target = joinContained(directory, file);
    if (!target) {
      throw new Error("Invalid Obsidian configuration path.");
    }
    return { vaultRoot, folder, directory, file, target };
  }

  private contained(location: Location): ContainedConfigFiles {
    return new ContainedConfigFiles(
      this.options.host,
      location.vaultRoot,
      location.directory,
    );
  }

  private files(file: ObsidianConfigFile): ReplaceableFiles {
    const files = this.options.host.workspace.files;
    if (!files.version || !files.replace) {
      throw new Error(
        t(
          "Lumiere cannot change {0} here: this window cannot replace files safely.",
          file,
        ),
      );
    }
    return files as ReplaceableFiles;
  }

  private async authorize(root: string, uri: string): Promise<void> {
    const check = this.options.host.workspace.files.authorize;
    if (!check) {
      throw new Error("Contained configuration file access is unavailable.");
    }
    await check(root, uri);
  }
}

function parse(source: string | undefined, file: string): unknown {
  if (source === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(source);
  } catch {
    throw new Error(
      t("{0} is not valid JSON, so Lumiere did not change it.", file),
    );
  }
}

/**
 * Two-space JSON with no final newline, which is what Obsidian appears to
 * write (`JSON.stringify(value, null, 2)`); not checked against a file
 * Obsidian wrote.
 */
function serialize(value: object): string {
  return JSON.stringify(value, null, 2);
}

function isSameVersion(
  before: FileVersion | undefined,
  after: FileVersion | undefined,
): boolean {
  if (!before || !after) {
    return before === after;
  }
  return before.mtime === after.mtime && before.size === after.size;
}
