import { headerParts } from "../../markdown/properties/header-parts";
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
  LinkResolver,
  VaultChange,
  VaultFile,
  VaultIndex,
} from "./api";
import { FileTable, vaultFile } from "./file-table";
import type { FileEntry } from "./file-table";
import { IndexBatch } from "./index-batch";
import { LinkMaps, outgoingLinks } from "./link-maps";
import { linkText, markdownPath } from "./link-text";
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
  isPartial = false;
  private options: IndexOptions;
  private readonly table = new FileTable();
  private readonly notes = new Map<string, NoteMetadata>();
  /** The header text of each note parsed from unsaved text: the open notes. */
  private readonly headers = new Map<string, string>();
  /** Notes whose text could not be parsed: their links are unknown. */
  private readonly unparsed = new Set<string>();
  /** Where each file's text last may have changed, in `clock` ticks. */
  private readonly revisions = new Map<string, number>();
  private clock = 0;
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
  private readonly batching = new IndexBatch({
    resolve: (sources) => this.links.resolveSources(sources),
    has: (source) => this.notes.has(source),
    report: (change) => this.emit(change),
  });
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

  revision(path: string): number {
    return this.revisions.get(path) ?? 0;
  }

  metadata(path: string): NoteMetadata | undefined {
    return this.notes.get(path);
  }

  get isComplete(): boolean {
    return !this.isPartial && this.unparsed.size === 0;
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
      { written: linkpathOfText(linktext, syntax), syntax },
      sourcePath,
      this.options,
    );
  }

  resolverFor(paths: readonly string[]): LinkResolver {
    const table = new FileTable();
    for (const path of paths) {
      table.set(vaultFile({ uri: "", path, mtime: 0, size: 0 }));
    }
    return (linktext, sourcePath, syntax = "wikilink") =>
      resolveCandidates(
        table,
        { written: linkpathOfText(linktext, syntax), syntax },
        sourcePath,
        this.options,
      )[0];
  }

  linkText(target: VaultFile, sourcePath: string): string {
    return linkText(this.table, target, sourcePath, this.options.linkFormat);
  }

  markdownPath(target: VaultFile, sourcePath: string): string {
    const { linkFormat } = this.options;
    return markdownPath(this.table, target, sourcePath, linkFormat);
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

  /**
   * Notes whose links could resolve differently after a file appears or
   * disappears at these paths: links by the file's name, and links to its
   * folder when it may be that folder's note.
   */
  affectedBy(...paths: string[]): Set<string> {
    const keys = new Set<string>();
    for (const path of paths) {
      keys.add(lookupKey(path));
      if (this.options.folderNote && nameOf(path) === this.options.folderNote) {
        keys.add(nameOf(folderOf(path)).toLowerCase());
      }
    }
    return this.links.sourcesMentioning(keys);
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

  /** Make many file changes, resolving each note they affect once. */
  batch(apply: () => void): void {
    this.batching.run(apply);
  }

  deleteFiles(paths: readonly string[]): void {
    this.batch(() => paths.forEach((path) => this.deleteFile(path)));
  }

  /** A file was created, or its size or time changed. */
  upsertFile(entry: FileEntry): void {
    const current = this.table.get(entry.path);
    const isNew = !current;
    this.revisions.set(entry.path, ++this.clock);
    if (!current || !isSameEntry(current, entry)) {
      this.storeFile(entry);
    }
    if (isNew) {
      this.batching.resolve(this.affectedBy(entry.path));
    }
    this.emit({ type: isNew ? "create" : "modify", path: entry.path });
  }

  deleteFile(path: string): void {
    if (!this.table.get(path)) {
      return;
    }
    this.forgetFile(path);
    this.batching.resolve(this.affectedBy(path));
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
    this.batching.resolve(affected);
    this.emit({ type: "rename", path: entry.path, oldPath });
  }

  /**
   * Parsed metadata for a note, or `undefined` when it can no longer be read.
   * `unsavedText` is the text of an open note it was parsed from: a note that
   * is typed in is parsed again after every pause, and while the text still
   * begins with the header the note was last parsed with, its properties are
   * those it had, which reading a large header's values would cost time to
   * tell.
   */
  setMetadata(
    path: string,
    metadata: NoteMetadata | undefined,
    unsavedText?: string,
  ): void {
    if (!this.table.get(path)) {
      return;
    }
    if (metadata) {
      this.unparsed.delete(path);
      this.setNote(path, metadata, unsavedText);
    } else {
      this.unparsed.add(path);
      this.noteChanged(this.notes.get(path), undefined);
      this.headers.delete(path);
      this.notes.delete(path);
      this.links.deleteSource(path);
      delete this.tagCounts;
    }
    this.emit({ type: "modify", path });
  }

  /** A note could not be parsed: until a parse succeeds, its links are unknown. */
  markUnparsed(path: string): void {
    if (this.table.get(path)) {
      this.unparsed.add(path);
    }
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

  private setNote(
    path: string,
    metadata: NoteMetadata,
    unsavedText?: string,
  ): void {
    const header = this.headers.get(path);
    const isSameHeader =
      unsavedText !== undefined &&
      header !== undefined &&
      startsWithHeader(unsavedText, header);
    this.noteChanged(this.notes.get(path), metadata, isSameHeader);
    const kept = isSameHeader ? header : headerOf(unsavedText);
    if (kept === undefined) {
      this.headers.delete(path);
    } else {
      this.headers.set(path, kept);
    }
    this.notes.set(path, metadata);
    this.links.setLinks(path, outgoingLinks(metadata));
    delete this.tagCounts;
  }

  private storeFile(entry: FileEntry): void {
    const before = this.table.get(entry.path);
    const file = vaultFile(entry);
    this.table.set(file);
    this.revisions.set(entry.path, ++this.clock);
    this.counters.files++;
    if (!before || Boolean(before.excluded) !== Boolean(file.excluded)) {
      this.counters.paths++;
    }
  }

  /**
   * The unsaved text of an open note changed, or its editor closed: what the
   * note says is not what the index last parsed. The host calls this when the
   * document changes, ahead of the pause that parses it.
   */
  touch(path: string): void {
    if (this.table.get(path)) {
      this.revisions.set(path, ++this.clock);
    }
  }

  private forgetFile(path: string): void {
    this.revisions.delete(path);
    this.headers.delete(path);
    this.unparsed.delete(path);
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
    isSameHeader = false,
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
    if (
      !before ||
      !after ||
      !(isSameHeader || sameFrontmatter(before, after))
    ) {
      this.counters.properties++;
    }
  }

  private emit(change: VaultChange): void {
    if (this.batching.holds(change)) {
      return;
    }
    for (const listener of [...this.changeListeners]) {
      listener(change);
    }
  }
}

function isSameEntry(file: VaultFile, entry: FileEntry): boolean {
  return (
    file.uri === entry.uri &&
    file.mtime === entry.mtime &&
    file.ctime === (entry.ctime || entry.mtime) &&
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

/** The header of a note's text, fences included, or `undefined` for none. */
function headerOf(text: string | undefined): string | undefined {
  return text === undefined ? undefined : headerParts(text)?.raw;
}

/**
 * Whether `text` has `header` for its header: it begins with it, and the
 * header's closing line ended in a line feed, so nothing typed after it can
 * join that line (`---` at the end of the text and a `x` typed after it do).
 */
function startsWithHeader(text: string, header: string): boolean {
  return header.endsWith("\n") && text.startsWith(header);
}

/**
 * Whether two parses of a note have the same properties, by their values:
 * time in proportion to the header's size, so a caller that knows the headers
 * are the same text does not ask (`setMetadata`). Frontmatter is plain parsed
 * YAML; anything else counts as changed.
 */
function sameFrontmatter(a: NoteMetadata, b: NoteMetadata): boolean {
  if (a.frontmatter === b.frontmatter) {
    return true;
  }
  if (!a.frontmatter || !b.frontmatter) {
    return false;
  }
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
