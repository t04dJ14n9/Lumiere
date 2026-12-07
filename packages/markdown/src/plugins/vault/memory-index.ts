import type { Disposer } from "@workshop/core";
import type { NoteMetadata } from "../../markdown/metadata";
import {
  linkpathOfText,
  lookupKey,
  nameOf,
  folderOf,
  type LinkSyntax,
} from "../../shared/vault-path";
import type {
  Backlink,
  IndexVersions,
  VaultChange,
  VaultFile,
  VaultIndex,
} from "./api";
import { FileTable, vaultFile } from "./file-table";
import type { FileEntry } from "./file-table";
import { LinkMaps, outgoingLinks } from "./link-maps";
import { linkText } from "./link-text";
import type { LinkFormat } from "./link-text";
import { resolveCandidates } from "./resolve";

export interface IndexOptions {
  root: string;
  folderNote: string;
  linkFormat: LinkFormat;
}

/**
 * The vault index held in memory: files, parsed metadata and link maps. It is
 * pure and synchronous; the host plugin feeds it from the file system, the
 * indexing worker and open documents, and decides when indexing has settled.
 */
export class MemoryVaultIndex implements VaultIndex {
  readonly root: string;
  private options: IndexOptions;
  private readonly table = new FileTable();
  private readonly notes = new Map<string, NoteMetadata>();
  private readonly counters = {
    files: 0,
    paths: 0,
    links: 0,
    aliases: 0,
    tags: 0,
    properties: 0,
  };
  private readonly links = new LinkMaps(
    (linkpath, source, syntax) => this.resolveLink(linkpath, source, syntax),
    () => {
      this.counters.links++;
    },
  );
  private readonly changeListeners = new Set<(change: VaultChange) => void>();
  private readonly resolveListeners = new Set<() => void>();
  private tagCounts?: Map<string, number>;

  /** Rise as the index changes (see `IndexVersions`); read them, do not set them. */
  readonly versions: IndexVersions = this.counters;

  constructor(options: IndexOptions) {
    this.root = options.root;
    this.options = options;
  }

  // Reading (the VaultIndex contract)

  files(): readonly VaultFile[] {
    return this.table.all();
  }

  file(path: string): VaultFile | undefined {
    return this.table.get(path);
  }

  metadata(path: string): NoteMetadata | undefined {
    return this.notes.get(path);
  }

  resolveLink(
    linktext: string,
    sourcePath: string,
    syntax: LinkSyntax = "wikilink",
  ): VaultFile | undefined {
    return this.resolveLinkCandidates(linktext, sourcePath, syntax)[0];
  }

  resolveLinkCandidates(
    linktext: string,
    sourcePath: string,
    syntax: LinkSyntax = "wikilink",
  ): readonly VaultFile[] {
    return resolveCandidates(
      this.table,
      linkpathOfText(linktext, syntax),
      sourcePath,
      this.options,
    );
  }

  linkText(target: VaultFile, sourcePath: string): string {
    return linkText(this.table, target, sourcePath, this.options.linkFormat);
  }

  resolvedLinks(sourcePath: string): ReadonlyMap<string, number> {
    return this.links.resolvedLinks(sourcePath);
  }

  unresolvedLinks(sourcePath: string): ReadonlyMap<string, number> {
    return this.links.unresolvedLinks(sourcePath);
  }

  backlinks(targetPath: string): readonly Backlink[] {
    return this.links.backlinks(targetPath);
  }

  /** Tag counts across the vault, keyed as written without `#` (`project/a`). */
  tags(): ReadonlyMap<string, number> {
    this.tagCounts ??= countTags(this.notes.values());
    return this.tagCounts;
  }

  onDidChange(listener: (change: VaultChange) => void): Disposer {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  onDidResolve(listener: () => void): Disposer {
    this.resolveListeners.add(listener);
    return () => {
      this.resolveListeners.delete(listener);
    };
  }

  // Writing (the vault host plugin)

  /**
   * Replace the whole file list. Metadata for kept files stays; only notes
   * whose links mention an added or removed file are resolved again.
   */
  replaceFiles(entries: readonly FileEntry[]): void {
    this.removeFilesExcept(new Set(entries.map((entry) => entry.path)));
    this.addFiles(entries);
  }

  /**
   * Whether the index holds `limit` files of the kind `path` is (a note, or
   * another file), counted apart as a listing's budget counts them.
   */
  isFull(path: string, limit: number): boolean {
    return this.table.countOfKind(path) >= limit;
  }

  /** Add or update files without events, as at start-up. */
  addFiles(entries: readonly FileEntry[]): void {
    const added: string[] = [];
    for (const entry of entries) {
      const current = this.table.get(entry.path);
      if (!current) {
        added.push(entry.path);
      }
      if (!current || !isSameEntry(current, entry)) {
        this.storeFile(entry);
      }
    }
    if (added.length > 0 && this.notes.size > 0) {
      this.links.resolveSources(this.affectedBy(...added));
    }
  }

  /** Forget every file not in `keep`, without events. */
  removeFilesExcept(keep: ReadonlySet<string>): void {
    const removed: string[] = [];
    for (const path of this.table.paths()) {
      if (!keep.has(path)) {
        this.forgetFile(path);
        removed.push(path);
      }
    }
    if (removed.length > 0 && this.notes.size > 0) {
      this.links.resolveSources(this.affectedBy(...removed));
    }
  }

  /** A file was created, or its size or time changed. */
  upsertFile(entry: FileEntry): void {
    const current = this.table.get(entry.path);
    const isNew = !current;
    if (!current || !isSameEntry(current, entry)) {
      this.storeFile(entry);
    }
    if (isNew) {
      this.links.resolveSources(this.affectedBy(entry.path));
    }
    this.emit({ type: isNew ? "create" : "modify", path: entry.path });
  }

  deleteFile(path: string): void {
    if (!this.table.get(path)) {
      return;
    }
    this.forgetFile(path);
    this.links.resolveSources(this.affectedBy(path));
    this.emit({ type: "delete", path });
  }

  renameFile(oldPath: string, entry: FileEntry): void {
    const metadata = this.notes.get(oldPath);
    this.forgetFile(oldPath);
    this.storeFile(entry);
    if (metadata) {
      this.setNote(entry.path, metadata);
    }
    const affected = this.affectedBy(oldPath, entry.path);
    affected.add(entry.path);
    this.links.resolveSources(affected);
    this.emit({ type: "rename", path: entry.path, oldPath });
  }

  /** Parsed metadata for a note, or `undefined` when it can no longer be read. */
  setMetadata(path: string, metadata: NoteMetadata | undefined): void {
    if (!this.table.get(path)) {
      return;
    }
    if (metadata) {
      this.setNote(path, metadata);
    } else {
      this.noteChanged(this.notes.get(path), undefined);
      this.notes.delete(path);
      this.links.deleteSource(path);
      delete this.tagCounts;
    }
    this.emit({ type: "modify", path });
  }

  /** Settings that change how links resolve re-resolve every note. */
  configure(options: Omit<IndexOptions, "root">): void {
    this.options = { ...options, root: this.root };
    // Even when every note resolves as before, a reader that resolves links
    // itself (the graph) must look again.
    this.counters.links++;
    this.links.resolveSources([...this.links.sources()]);
  }

  /** Called by the host when the indexing queue has drained. */
  notifyResolved(): void {
    for (const listener of [...this.resolveListeners]) {
      listener();
    }
  }

  private setNote(path: string, metadata: NoteMetadata): void {
    this.noteChanged(this.notes.get(path), metadata);
    this.notes.set(path, metadata);
    this.links.setLinks(path, outgoingLinks(metadata));
    delete this.tagCounts;
  }

  private storeFile(entry: FileEntry): void {
    const before = this.table.get(entry.path);
    const file = vaultFile(entry);
    this.table.set(file);
    this.counters.files++;
    if (!before || Boolean(before.excluded) !== Boolean(file.excluded)) {
      this.counters.paths++;
    }
  }

  private forgetFile(path: string): void {
    if (this.table.delete(path)) {
      this.counters.files++;
      this.counters.paths++;
    }
    this.noteChanged(this.notes.get(path), undefined);
    if (this.notes.delete(path)) {
      delete this.tagCounts;
    }
    this.links.deleteSource(path);
  }

  /** Raise the counters a note's new metadata (or its loss) moves. */
  private noteChanged(
    before: NoteMetadata | undefined,
    after: NoteMetadata | undefined,
  ): void {
    if (before === after) {
      return;
    }
    if (!sameList(before?.aliases, after?.aliases)) {
      this.counters.aliases++;
    }
    if (!sameList(tagNames(before), tagNames(after))) {
      this.counters.tags++;
    }
    if (!before || !after || !sameFrontmatter(before, after)) {
      this.counters.properties++;
    }
  }

  /**
   * Notes whose links could resolve differently after a file appears or
   * disappears at these paths: links by the file's name, and links to its
   * folder when it may be that folder's note.
   */
  private affectedBy(...paths: string[]): Set<string> {
    const keys = new Set<string>();
    for (const path of paths) {
      keys.add(lookupKey(path));
      if (this.options.folderNote && nameOf(path) === this.options.folderNote) {
        keys.add(nameOf(folderOf(path)).toLowerCase());
      }
    }
    return this.links.sourcesMentioning(keys);
  }

  private emit(change: VaultChange): void {
    for (const listener of [...this.changeListeners]) {
      listener(change);
    }
  }
}

function isSameEntry(file: VaultFile, entry: FileEntry): boolean {
  return (
    file.uri === entry.uri &&
    file.mtime === entry.mtime &&
    file.size === entry.size &&
    Boolean(file.excluded) === Boolean(entry.excluded)
  );
}

function tagNames(note: NoteMetadata | undefined): string[] {
  return note?.tags.map(({ tag }) => tag) ?? [];
}

function sameList(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return (
    left.length === right.length &&
    left.every((value, position) => value === right[position])
  );
}

/** Frontmatter is plain parsed YAML; anything else counts as changed. */
function sameFrontmatter(a: NoteMetadata, b: NoteMetadata): boolean {
  try {
    return JSON.stringify(a.frontmatter) === JSON.stringify(b.frontmatter);
  } catch {
    return false;
  }
}

function countTags(notes: Iterable<NoteMetadata>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    for (const { tag } of note.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return counts;
}
