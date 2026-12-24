import type { Disposer } from "@workshop/core";
import { SourceCoordinates } from "../../shared/document/coordinates";
import type {
  Navigation,
  OpenPlace,
  NavigationIntent,
  OpenOptions,
} from "../../shared/host";
import { isMarkdownPath } from "../../shared/vault-path";
import type { Vault, VaultChange, Vaults, VaultSystem } from "./api";
import { VaultIndexer } from "./indexer";
import { MemoryVaultIndex } from "./memory-index";
import { findVaultRoot, foldersUpTo } from "./roots";
import { t } from "@workshop/l10n";

export interface RegistryEvents {
  changed(root: string, change: VaultChange): void;
  resolved(root: string): void;
  error(message: string, error: unknown): void;
}

/** A folder outside the workspace: its listing, kept until a file in it changes. */
interface LooseFolder {
  readonly index: MemoryVaultIndex;
  /** Whether the listing has landed; before that, the open note is seeded. */
  isListed: boolean;
  /** Resolves when the listing has landed, or has failed and the folder is forgotten. */
  readonly listed: Promise<void>;
  readonly stop: Disposer;
}

/**
 * One index per vault, shared by every editor panel and view in the window.
 * A vault is indexed the first time a note in it is opened, or a PDF's
 * backlinks are first asked for, and stays indexed for the session, as in
 * Obsidian.
 */
export class VaultRegistry implements Vaults {
  /** Vaults by root, available once their file list is known. */
  private readonly ready = new Map<string, Promise<IndexedVault>>();
  /** Vaults by root from the moment indexing starts, for routing open documents. */
  private readonly opened = new Map<string, IndexedVault>();
  private parser?: ReturnType<VaultSystem["createParser"]>;
  /** What reads the latest text of each open note, without the indexing delay. */
  private readonly openTexts = new Map<string, () => string>();
  private readonly rootByFolder = new Map<string, Promise<string>>();
  private readonly looseFolders = new Map<string, LooseFolder>();

  constructor(
    private readonly system: VaultSystem,
    private readonly events: RegistryEvents,
    private readonly navigation?: Navigation,
  ) {}

  async forDocument(uri: string): Promise<Vault> {
    const workspace = this.system.workspaceFolder(uri);
    if (!workspace) {
      return this.looseVault(uri);
    }
    const root = await this.findRoot(uri, workspace);
    let pending = this.ready.get(root);
    if (!pending) {
      pending = this.openVault(root);
      this.ready.set(root, pending);
    }
    const vault = await pending;
    vault.seedDocument(uri);
    return vault;
  }

  async forWorkspace(): Promise<Vault | undefined> {
    const folder = this.system.workspaceFolders()[0];
    // A note at the folder's root finds the folder's own vault.
    return folder ? this.forDocument(`${folder}/`) : undefined;
  }

  async hasRootMarker(uri: string): Promise<boolean> {
    const workspace = this.system.workspaceFolder(uri);
    if (!workspace) {
      return false;
    }
    const markers = this.system.settings(workspace).rootMarkers;
    const folders = foldersUpTo(uri, workspace);
    const found = await Promise.all(
      folders.map((folder) => this.hasMarkerIn(folder, markers)),
    );
    return found.includes(true);
  }

  async rootOf(uri: string): Promise<string | undefined> {
    const workspace = this.system.workspaceFolder(uri);
    return workspace ? this.findRoot(uri, workspace) : undefined;
  }

  async locate(
    uri: string,
  ): Promise<{ vault: Vault; path: string } | undefined> {
    if (!this.system.workspaceFolder(uri)) {
      return undefined;
    }
    const vault = await this.forDocument(uri);
    const path = vault.pathOf(uri);
    return path === undefined ? undefined : { vault, path };
  }

  async text(uri: string): Promise<string> {
    const open = this.openTexts.get(uri);
    if (open !== undefined) {
      return open();
    }
    return new TextDecoder().decode(await this.system.read(uri));
  }

  async open(
    uri: string,
    options: {
      offset?: number;
      side?: boolean;
      tab?: boolean;
      column?: number;
      fragment?: string;
      fromLink?: boolean;
      preserveFocus?: boolean;
    } = {},
  ): Promise<void> {
    const root = await this.openingRoot(uri);
    // Callers (Outline, Backlinks, the graph) have nothing to show for a
    // refusal: without this the click would do nothing and leave no trace.
    if (!root || !this.navigation) {
      this.events.error(
        root
          ? "Could not open a note: navigation is not available"
          : "Could not open a note outside its vault",
        uri,
      );
      return;
    }
    // The editor counts line breaks as one character; the file may use CRLF.
    const at =
      options.offset === undefined
        ? undefined
        : new SourceCoordinates(await this.text(uri)).toEditor(options.offset);
    const intent =
      options.column === undefined ? undefined : this.navigation.begin();
    if (intent) {
      intent.column = options.column!;
    }
    // Trailing arguments only where there is something to say.
    let extra: [(NavigationIntent | undefined)?, OpenOptions?] = intent
      ? [intent]
      : [];
    const { fromLink, preserveFocus } = options;
    if (fromLink || preserveFocus) {
      extra = [intent, { fromLink, preserveFocus }];
    }
    await this.navigation.open(
      root,
      uri,
      options.fragment ?? "",
      openPlace(options),
      at,
      ...extra,
    );
  }

  /** The root of the vault a note opens in (see `looseVault` outside the workspace). */
  private async openingRoot(uri: string): Promise<string | undefined> {
    if (!this.system.workspaceFolder(uri)) {
      return looseRoot(uri);
    }
    return (await this.locate(uri))?.vault.index.root;
  }

  all(): readonly Vault[] {
    return [...this.opened.values()];
  }

  /** An open note's unsaved text replaces its file on disk in the index. */
  setOverlay(uri: string, text: () => string): void {
    this.openTexts.set(uri, text);
    const owner = this.owner(uri);
    if (owner && isMarkdownPath(owner.path)) {
      owner.vault.indexer.setOverlay(owner.path, text, uri);
    }
  }

  clearOverlay(uri: string): void {
    this.openTexts.delete(uri);
    const owner = this.owner(uri);
    owner?.vault.indexer.clearOverlay(owner.path);
  }

  applySettings(): void {
    this.rootByFolder.clear();
    this.forgetLooseFolders();
    for (const vault of this.opened.values()) {
      vault.indexer.applySettings();
    }
  }

  async dispose(): Promise<void> {
    const vaults = [...this.opened.values()];
    this.rootByFolder.clear();
    this.ready.clear();
    this.opened.clear();
    this.forgetLooseFolders();
    await Promise.all(vaults.map((vault) => vault.indexer.dispose()));
    this.parser?.dispose();
  }

  private async findRoot(uri: string, workspace: string): Promise<string> {
    const folders = foldersUpTo(uri, workspace);
    const cacheKey = `${workspace}\0${folders[0] ?? workspace}`;
    let pending = this.rootByFolder.get(cacheKey);
    if (!pending) {
      const markers = this.system.settings(workspace).rootMarkers;
      pending = findVaultRoot(folders, (folder) =>
        this.hasMarkerIn(folder, markers),
      ).then((root) => root ?? workspace);
      this.rootByFolder.set(cacheKey, pending);
    }
    return pending;
  }

  /** Whether a folder holds one of the root markers: an existence check only. */
  private async hasMarkerIn(
    folder: string,
    markers: readonly string[],
  ): Promise<boolean> {
    const checks = await Promise.all(
      markers.map((marker) => this.system.exists(`${folder}/${marker}`)),
    );
    return checks.includes(true);
  }

  private async openVault(root: string): Promise<IndexedVault> {
    this.parser ??= this.system.createParser();
    const store = this.system.store(root);
    const indexer = new VaultIndexer({
      root,
      fs: this.system,
      ...(store && { store }),
      parse: this.parser.parse,
      hash: (text) => this.system.hash(text),
      settings: () => this.system.settings(root),
      onResolved: () => this.events.resolved(root),
      onPartial: () =>
        this.system.warn(
          t(
            "This vault has more than 50,000 notes or 50,000 other files. VSCodian indexes the first 50,000 of each.",
          ),
        ),
      onError: (message, error) => this.events.error(message, error),
    });
    indexer.index.onDidChange((change) => this.events.changed(root, change));
    const vault = new IndexedVault(root, indexer, this.ignoresCase(root));
    this.opened.set(root, vault);
    for (const [uri, text] of this.openTexts) {
      const owner = this.owner(uri);
      if (owner?.vault === vault && isMarkdownPath(owner.path)) {
        vault.indexer.setOverlay(owner.path, text, uri);
      }
    }
    // Do not await indexer.ready here: panel/settings prepare must not sit on the
    // cold-start file-list budget. Seed the opened note; reconcile continues via
    // indexer.ready / vault.settled() in the background.
    return vault;
  }

  /**
   * A note outside every workspace folder is a vault of its own folder: only
   * the files beside it, so relative links work, with no indexing. The folder
   * is listed once and kept until a file in it changes (`looseFolder`).
   */
  private async looseVault(uri: string): Promise<Vault> {
    const root = looseRoot(uri);
    const ignoreCase = this.ignoresCase(root);
    const folder = this.looseFolder(root);
    const openedPath = pathInside(root, uri, ignoreCase);
    // Until the listing lands, the open note is in the index so its links
    // resolve. Afterwards the listing is the truth: a seed would overwrite the
    // listed stats with zeros.
    if (openedPath !== undefined && !folder.isListed) {
      folder.index.addFiles([
        {
          uri,
          path: openedPath,
          mtime: 0,
          size: 0,
          excluded: false,
        },
      ]);
    }
    // Listing continues in the background; open must not wait the ready budget.
    return {
      index: folder.index,
      settled: () => folder.listed,
      listed: () => folder.listed,
      pathOf: (target) => pathInside(root, target, ignoreCase),
    };
  }

  /**
   * The listing of a folder outside the workspace, kept until a change in the
   * folder. Only a `file:` folder is kept and watched: other schemes (untitled,
   * git, virtual file systems) may report no changes, so they are listed each
   * time, as before.
   */
  private looseFolder(root: string): LooseFolder {
    const cached = this.looseFolders.get(root);
    if (cached) {
      return cached;
    }
    const isKept = root.startsWith("file:");
    const folder = this.listLooseFolder(root, isKept);
    if (isKept) {
      this.looseFolders.set(root, folder);
    }
    return folder;
  }

  /**
   * Lists a folder. A kept folder is watched from before its listing starts,
   * so a change meanwhile is not missed.
   */
  private listLooseFolder(root: string, isWatched: boolean): LooseFolder {
    const index = new MemoryVaultIndex({
      root,
      folderNote: "",
      linkFormat: "shortest",
    });
    // Object properties are evaluated in order: the watch starts before the list.
    const folder: LooseFolder = {
      index,
      isListed: false,
      stop: isWatched
        ? this.system.watchFolder(root, () =>
            this.forgetLooseFolder(root, folder),
          )
        : () => {},
      listed: this.system
        .list(root, 1_000, true)
        .then((listing) => {
          index.isPartial = listing.partial;
          index.replaceFiles(listing.files);
          folder.isListed = true;
        })
        .catch((error) => {
          this.events.error("Could not list the folder", error);
          this.forgetLooseFolder(root, folder);
        }),
    };
    return folder;
  }

  private forgetLooseFolder(root: string, folder: LooseFolder): void {
    if (this.looseFolders.get(root) !== folder) {
      return;
    }
    this.looseFolders.delete(root);
    void folder.stop();
  }

  private forgetLooseFolders(): void {
    for (const [root, folder] of this.looseFolders) {
      this.forgetLooseFolder(root, folder);
    }
  }

  private ignoresCase(root: string): boolean {
    return this.system.ignoresCase(root);
  }

  /** The nearest opened vault containing a URI. */
  private owner(
    uri: string,
  ): { vault: IndexedVault; path: string } | undefined {
    let best: { vault: IndexedVault; path: string } | undefined;
    for (const vault of this.opened.values()) {
      const path = vault.pathOf(uri);
      const isNearer =
        !best || vault.index.root.length > best.vault.index.root.length;
      if (path !== undefined && isNearer) {
        best = { vault, path };
      }
    }
    return best;
  }
}

class IndexedVault implements Vault {
  constructor(
    private readonly root: string,
    readonly indexer: VaultIndexer,
    private readonly ignoreCase: boolean,
  ) {}

  get index() {
    return this.indexer.index;
  }

  settled(edits?: boolean): Promise<void> {
    return this.indexer.settled(edits);
  }

  listed(): Promise<void> {
    return this.indexer.fileListReady;
  }

  pathOf(uri: string): string | undefined {
    return pathInside(this.root, uri, this.ignoreCase);
  }

  seedDocument(uri: string): void {
    const path = this.pathOf(uri);
    if (path && isMarkdownPath(path)) {
      this.indexer.seedFile(uri, path);
    }
  }
}

function looseRoot(uri: string): string {
  return uri.slice(0, uri.lastIndexOf("/"));
}

/**
 * The path below `root`, in the URI's own case. Where file names ignore case
 * the workspace folder may be spelled differently from the note's URI (a
 * drive letter, a folder typed by hand), and the note is still inside.
 */
function pathInside(
  root: string,
  uri: string,
  ignoreCase: boolean,
): string | undefined {
  const prefix = root.replace(/\/+$/, "") + "/";
  const head = uri.slice(0, prefix.length);
  const isInside = ignoreCase
    ? head.toLowerCase() === prefix.toLowerCase()
    : head === prefix;
  if (!isInside) {
    return undefined;
  }
  try {
    return decodeURIComponent(uri.slice(prefix.length));
  } catch {
    return undefined;
  }
}

/** Beside wins over a tab of its own; neither opens it here. */
function openPlace(options: { side?: boolean; tab?: boolean }): OpenPlace {
  if (options.side) {
    return "side";
  }
  return options.tab ? "tab" : "here";
}
