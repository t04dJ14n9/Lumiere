import { isMarkdownPath } from "../../shared/vault-path";
import type { VaultFile } from "./api";

/** What the host knows about a file before the index adds derived fields. */
export interface FileEntry {
  uri: string;
  path: string;
  mtime: number;
  size: number;
  excluded?: boolean;
}

export function vaultFile(entry: FileEntry): VaultFile {
  const slash = entry.path.lastIndexOf("/");
  const name = slash < 0 ? entry.path : entry.path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1) : "";
  const basename = dot > 0 ? name.slice(0, dot) : name;
  return {
    ...entry,
    basename,
    extension,
  };
}

function fileLookupKey(file: VaultFile): string {
  const ext = file.extension;
  if (ext === "md" || ext === "markdown" || /^(?:md|markdown)$/i.test(ext)) {
    return file.basename.toLowerCase();
  }
  return (ext ? `${file.basename}.${ext}` : file.basename).toLowerCase();
}

/**
 * Every file in a vault by path, plus Obsidian's `uniqueFileLookup`: files
 * grouped by lower-case basename, which answers bare-name links without a
 * scan.
 */
export class FileTable {
  private readonly byPath = new Map<string, VaultFile>();
  private readonly byLowerPath = new Map<string, VaultFile>();
  private readonly byKey = new Map<string, VaultFile[]>();
  private sorted?: VaultFile[];
  private noteCount = 0;

  get size(): number {
    return this.byPath.size;
  }

  /** How many files of the kind `path` is the table holds: notes and other files, counted apart. */
  countOfKind(path: string): number {
    return isMarkdownPath(path) ? this.noteCount : this.size - this.noteCount;
  }

  all(): readonly VaultFile[] {
    this.sorted ??= [...this.byPath.values()].sort((a, b) =>
      a.path < b.path ? -1 : 1,
    );
    return this.sorted;
  }

  /** Every path, unsorted; cheaper than `all()` when order does not matter. */
  paths(): string[] {
    return [...this.byPath.keys()];
  }

  get(path: string): VaultFile | undefined {
    return this.byPath.get(path);
  }

  /** Links ignore case, as in Obsidian; an exact-case match wins. */
  find(path: string): VaultFile | undefined {
    return this.byPath.get(path) ?? this.byLowerPath.get(path.toLowerCase());
  }

  withKey(key: string): readonly VaultFile[] {
    return this.byKey.get(key) ?? EMPTY_FILES;
  }

  /** True when a folder at this path contains at least one file. */
  hasFolder(folder: string): boolean {
    const prefix = folder.toLowerCase() + "/";
    for (const path of this.byLowerPath.keys()) {
      if (path.startsWith(prefix)) {
        return true;
      }
    }
    return false;
  }

  set(file: VaultFile): void {
    this.delete(file.path);
    this.byPath.set(file.path, file);
    this.noteCount += isMarkdownPath(file.path) ? 1 : 0;
    this.byLowerPath.set(file.path.toLowerCase(), file);
    const key = fileLookupKey(file);
    const list = this.byKey.get(key);
    if (list) {
      list.push(file);
    } else {
      this.byKey.set(key, [file]);
    }
    delete this.sorted;
  }

  delete(path: string): VaultFile | undefined {
    const file = this.byPath.get(path);
    if (!file) {
      return undefined;
    }
    this.byPath.delete(path);
    this.noteCount -= isMarkdownPath(path) ? 1 : 0;
    const key = fileLookupKey(file);
    const rest = this.withKey(key).filter((other) => other !== file);
    if (rest.length > 0) {
      this.byKey.set(key, rest);
    } else {
      this.byKey.delete(key);
    }
    this.releaseLowerPath(file, rest);
    delete this.sorted;
    return file;
  }

  /**
   * Two files whose paths differ only in case (a case-sensitive disk) share
   * one case-insensitive slot, held by the last one set. When that one goes,
   * the other, which has the same basename key and so is in `sameKey`, takes
   * the slot over: dropping it would leave that file unfindable without its
   * exact case.
   */
  private releaseLowerPath(
    file: VaultFile,
    sameKey: readonly VaultFile[],
  ): void {
    const lower = file.path.toLowerCase();
    if (this.byLowerPath.get(lower) !== file) {
      return;
    }
    const variant = sameKey.find((other) => other.path.toLowerCase() === lower);
    if (variant) {
      this.byLowerPath.set(lower, variant);
    } else {
      this.byLowerPath.delete(lower);
    }
  }
}

const EMPTY_FILES: readonly VaultFile[] = [];
