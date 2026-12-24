import type { Disposer } from "@workshop/core";
import type { NoteMetadata } from "../../markdown/metadata";
import type { LinkSyntax } from "../../shared/vault-path";
export interface VaultFile {
  path: string;
  basename: string;
  extension: string;
  mtime: number;
  /** When the file was created; its modified time where the file system says none. */
  ctime: number;
  size: number;
  uri: string;
  /**
   * Matched by `vscodian.markdown.vault.excludedFiles`. As in Obsidian, an
   * excluded file is still indexed and links to it resolve, but quick switcher,
   * suggestions, search and unlinked mentions leave it out.
   */
  excluded?: boolean;
}
export type VaultChange =
  | { type: "create" | "modify" | "delete"; path: string }
  | { type: "rename"; path: string; oldPath: string };
export interface Backlink {
  path: string;
  count: number;
}
/**
 * Counters that rise when what a reader derives from the index may differ,
 * and only then, so a reader that cached a result keeps it while the
 * counters it used stand still. `vault/resolved` fires after every typing
 * pause in an open note; most pauses change none of them.
 */
export interface IndexVersions {
  /** `files()` lists something else: a file was added, removed or replaced (a new time or size counts). */
  readonly files: number;
  /** A file was added or removed, or its `excluded` flag flipped; a new time or size does not count. */
  readonly paths: number;
  /** The resolved or unresolved links of some note changed, or link resolution settings did. */
  readonly links: number;
  /** The aliases of some note changed. */
  readonly aliases: number;
  /** The tags of some note changed. */
  readonly tags: number;
  /** A note gained or lost its parsed metadata, or its frontmatter changed. */
  readonly properties: number;
}
/** `VaultIndex.resolveLink`, over the vault as another file list. */
export type LinkResolver = (
  linktext: string,
  sourcePath: string,
  syntax?: LinkSyntax,
) => VaultFile | undefined;
export interface VaultIndex {
  /** A listing or subsequent file event omitted files. */
  readonly isPartial: boolean;
  /**
   * Whether every note's links are known: false while the listing is partial
   * or a note could not be parsed, so a link from it may be missing.
   */
  readonly isComplete: boolean;
  readonly root: string;
  readonly versions: IndexVersions;
  /**
   * Rises whenever the text of a note may have changed, and only then: a file
   * event for it (even with the same time and size, which a program can leave
   * after rewriting the file), its unsaved text changing in an editor (before
   * the index has parsed it), and its editor closing. A parse does not raise
   * it, so a reader that kept what it took from a note's text keeps it while
   * this stands still. `0` for a path that is not in the index.
   */
  revision(path: string): number;
  files(): readonly VaultFile[];
  file(path: string): VaultFile | undefined;
  metadata(path: string): NoteMetadata | undefined;
  resolveLink(
    linktext: string,
    sourcePath: string,
    syntax?: LinkSyntax,
  ): VaultFile | undefined;
  resolveLinkCandidates(
    linktext: string,
    sourcePath: string,
    syntax?: LinkSyntax,
  ): readonly VaultFile[];
  /**
   * `resolveLink` as it will answer when the vault holds exactly `paths`, the
   * files after a rename, so a note's links can be read from its new path
   * before the rename is done. Building it reads every path once.
   */
  resolverFor(paths: readonly string[]): LinkResolver;
  linkText(target: VaultFile, sourcePath: string): string;
  /**
   * The path a new Markdown link from `sourcePath` writes, not yet encoded:
   * the New link format, with a note's `.md`.
   */
  markdownPath(target: VaultFile, sourcePath: string): string;
  resolvedLinks(sourcePath: string): ReadonlyMap<string, number>;
  unresolvedLinks(sourcePath: string): ReadonlyMap<string, number>;
  backlinks(targetPath: string): readonly Backlink[];
  /**
   * The parsed notes with a link that could resolve differently when a file
   * appears or disappears at one of `paths`: by its name, or its folder's.
   */
  affectedBy(...paths: string[]): ReadonlySet<string>;
  tags(): ReadonlyMap<string, number>;
  onDidChange(listener: (change: VaultChange) => void): Disposer;
  onDidResolve(listener: () => void): Disposer;
}
/** A file as the host lists it, relative to the vault root. */
export interface ListedFile {
  uri: string;
  path: string;
  mtime: number;
  /** When the file was created; absent or 0 where the file system says none. */
  ctime?: number;
  size: number;
  /**
   * The file's times and size are not read yet (all 0): the listing's
   * `stats` brings them. A host may list files other than notes this way:
   * stating every file of a large repository delays the index.
   */
  statPending?: true;
}
/** A vault listing (see `VaultFileSystem.list`). */
export interface VaultListing {
  files: ListedFile[];
  partial: boolean;
  /** The stats of the files listed with `statPending`, read after the listing. */
  stats?: Promise<ListedFile[]>;
}
export type FileEvent =
  | { type: "create" | "change"; file: ListedFile }
  | { type: "delete"; path: string }
  | { type: "rename"; oldPath: string; file: ListedFile };
/** What the indexer needs from the file system, so tests can use memory. */
export interface VaultFileSystem {
  /** Files under the root outside ignored folders, up to `limit` notes and `limit` other files (ListingBudget); only the root's own files when `shallow`. */
  list(root: string, limit: number, shallow?: boolean): Promise<VaultListing>;
  read(uri: string): Promise<Uint8Array>;
  /**
   * File events under the root; created and changed files carry fresh stats.
   * A folder created or moved in reports its files as a listing keeps them,
   * up to `limit` notes and `limit` other files (ListingBudget); when a
   * moved folder has more, a `delete` of its old path follows its renames.
   */
  watch(
    root: string,
    listener: (event: FileEvent) => void,
    limit?: number,
    /** Wraps the events of a folder that appeared or moved, so they are taken as one. */
    together?: (deliver: () => void) => void,
  ): Disposer;
}
/** Where one vault's snapshot files are kept between sessions. */
export interface SnapshotStore {
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
}
/** Parses note text, in the indexing worker in the extension. */
export type NoteParser = (text: string) => Promise<NoteMetadata>;
export interface VaultSettings {
  folderNote: string;
  linkFormat: "shortest" | "relative" | "absolute";
  excludedFiles: readonly string[];
  /**
   * Whether `excludedFiles` was written in VS Code's settings, where entries
   * with wildcards are globs (see `exclusionMatcher`). Filters read from
   * `.obsidian/app.json` are Obsidian's patterns, with no globs.
   */
  excludedFilesAllowGlobs: boolean;
  rootMarkers: readonly string[];
}
/**
 * The VS Code side of the vault plugin, provided by the bootstrap so that
 * the plugin itself stays testable without VS Code.
 */
export interface VaultSystem extends VaultFileSystem {
  /** The workspace folder containing this URI, if any. */
  workspaceFolder(uri: string): string | undefined;
  workspaceFolders(): readonly string[];
  /**
   * Whether file names under this URI ignore case (VS Code: `file:` URIs on
   * Windows and macOS), so a note's URI may differ in case from its folder's.
   */
  ignoresCase(uri: string): boolean;
  exists(uri: string): Promise<boolean>;
  /** Persistent storage for a vault's snapshot; absent without a workspace. */
  store(root: string): SnapshotStore | undefined;
  settings(root: string): VaultSettings;
  onSettingsChanged(listener: () => void): Disposer;
  /**
   * A text document's unsaved text changed. `text` reads it as it is when
   * called, so a listener that waits (the index does) takes it once.
   */
  onDocumentChanged(
    listener: (uri: string, text: () => string) => void,
  ): Disposer;
  onDocumentClosed(listener: (uri: string) => void): Disposer;
  createParser(): { parse: NoteParser; dispose(): void };
  hash(text: string): string;
  warn(message: string): void;
  /**
   * File events directly in a folder outside the workspace, not below it (a
   * loose note's folder). A file created, changed or deleted there calls the
   * listener once, with no details. Disposing the watch ends the events.
   */
  watchFolder(folder: string, listener: () => void): Disposer;
}
/** One vault: its index and the operations that need the whole vault. */
export interface Vault {
  readonly index: VaultIndex;
  /**
   * Resolves when indexing has caught up with the file system. `edits` also
   * parses unsaved edits still in their typing pause.
   */
  settled(edits?: boolean): Promise<void>;
  /**
   * Resolves when the file system has been listed: links resolve to every
   * file, though notes may still wait to be parsed.
   */
  listed(): Promise<void>;
  /** The vault path of a URI inside this vault, or `undefined`. */
  pathOf(uri: string): string | undefined;
}
export interface Vaults {
  /** The vault that contains a note, indexed on first use (DESIGN §12.1). */
  forDocument(uri: string): Promise<Vault>;
  /** The vault of each workspace folder, for commands with no note open. */
  forWorkspace(): Promise<Vault | undefined>;
  /** A URI's vault and vault path, or `undefined` outside the workspace. */
  locate(uri: string): Promise<{ vault: Vault; path: string } | undefined>;
  /**
   * Whether a note's vault starts at a root marker (`vault.rootMarkers`), not
   * at its workspace folder. Only marker files are checked: nothing is listed
   * or indexed. A note outside every workspace folder has no marker.
   */
  hasRootMarker(uri: string): Promise<boolean>;
  /**
   * The root folder of the vault a file belongs to, or `undefined` outside the
   * workspace. Only marker files are checked: nothing is listed or indexed.
   */
  rootOf(uri: string): Promise<string | undefined>;
  /** A note's current text: unsaved text while it is open, else the file. */
  text(uri: string): Promise<string>;
  /**
   * Open a vault file in the editor, at an offset in its current text when
   * given (for example a heading or a link found in that text). A `fragment`
   * is forwarded to the native viewer for non-Markdown files (PDF `#page=`).
   * `side` opens it in the group beside; `tab` in a tab of its own that
   * stays open (Obsidian's new tab); `column` in that editor group.
   */
  open(
    uri: string,
    options?: {
      offset?: number;
      side?: boolean;
      tab?: boolean;
      column?: number;
      fragment?: string;
      fromLink?: boolean;
      preserveFocus?: boolean;
    },
  ): Promise<void>;
  all(): readonly Vault[];
}

declare module "@workshop/core" {
  interface Services {
    vault: VaultIndex;
    vaults: Vaults;
    vaultSystem: VaultSystem;
  }
  interface Events {
    /** @mode emit */ "vault/changed": (
      root: string,
      change: VaultChange,
    ) => void;
    /** @mode emit */ "vault/resolved": (root: string) => void;
  }
}
