import * as vscode from "vscode";
import type { Configuration } from "../shared/configuration";
import { createConfiguration } from "./configuration-access";
import { createHash } from "node:crypto";
import type {
  FileEvent,
  ListedFile,
  SnapshotStore,
  VaultListing,
  VaultSettings,
  VaultSystem,
} from "../plugins/vault/api";
import { hasExplicitSetting } from "../shared/configuration";
import { globToRegExp, isIgnoredPath } from "../plugins/vault/exclusion";
import { FILE_LIMIT } from "../plugins/vault/file-limit";
import { ListingBudget } from "../plugins/vault/listing-budget";
import { isMarkdownPath } from "../shared/vault-path";
import { createVaultParser } from "./vault-parser";
import { nodeWorkerLauncher } from "./node-workers";
import { workersFolder } from "./running-extension";

/** Directory reads and stats run this many at a time while listing a vault. */
export const STAT_CONCURRENCY = 32;

/** The VS Code side of the vault plugin (DESIGN §12). */
export function createVaultSystem(
  context: vscode.ExtensionContext,
  configuration: Configuration = createConfiguration(),
): VaultSystem {
  return {
    workspaceFolder: (uri) =>
      vscode.workspace
        .getWorkspaceFolder(vscode.Uri.parse(uri))
        ?.uri.toString(),
    // VS Code's getWorkspaceFolder ignores path case for these, as the file
    // system does: the vault has to agree, or it refuses notes it contains.
    ignoresCase: (uri) =>
      uri.startsWith("file:") &&
      (process.platform === "win32" || process.platform === "darwin"),
    workspaceFolders: () =>
      (vscode.workspace.workspaceFolders ?? []).map((folder) =>
        folder.uri.toString(),
      ),
    exists,
    list: listVault,
    read: async (uri) => vscode.workspace.fs.readFile(vscode.Uri.parse(uri)),
    watch: watchVault,
    watchFolder,
    store: (root) => snapshotStore(context.storageUri, root),
    settings: (root) => vaultSettings(configuration, root),
    onSettingsChanged: (listener) => configuration.onDidChange(listener),
    onDocumentChanged: (listener) =>
      toDisposer(
        vscode.workspace.onDidChangeTextDocument(
          ({ document, contentChanges }) => {
            if (contentChanges.length > 0 && isNote(document)) {
              listener(document.uri.toString(), () => document.getText());
            }
          },
        ),
      ),
    onDocumentClosed: (listener) =>
      toDisposer(
        vscode.workspace.onDidCloseTextDocument((document) => {
          if (isNote(document)) {
            listener(document.uri.toString());
          }
        }),
      ),
    // The bundle runs from dist/, the worker is in dist/markdown/workers.
    createParser: () =>
      createVaultParser(
        nodeWorkerLauncher(workersFolder(context.extensionUri)),
      ),
    hash: (text) => createHash("sha256").update(text).digest("hex"),
    warn: (message) => void vscode.window.showWarningMessage(message),
  };
}

function isNote(document: vscode.TextDocument): boolean {
  // `.markdown` is a note too, as the index and the Node host count it.
  return isMarkdownPath(document.uri.path);
}

function toDisposer(disposable: vscode.Disposable): () => void {
  return () => disposable.dispose();
}

async function exists(uri: string): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(vscode.Uri.parse(uri));
    return true;
  } catch {
    return false;
  }
}

function vaultSettings(
  configuration: Configuration,
  root: string,
): VaultSettings {
  return {
    folderNote: configuration.get("links.folderNote", "index.md", root),
    linkFormat: configuration.get("links.newLinkFormat", "shortest", root),
    excludedFiles: configuration.get<string[]>("vault.excludedFiles", [], root),
    excludedFilesAllowGlobs: hasExplicitSetting(
      configuration.inspect("vault.excludedFiles", root),
    ),
    rootMarkers: configuration.get("vault.rootMarkers", [".obsidian"], root),
  };
}

/** The vault path of a URI under a root, decoded (`My Note.md`). */
function relativePath(root: vscode.Uri, uri: vscode.Uri): string | undefined {
  const base = root.path.replace(/\/+$/, "") + "/";
  return uri.path.startsWith(base) ? uri.path.slice(base.length) : undefined;
}

/**
 * Walk the vault, skipping hidden folders, `node_modules`, what VS Code's
 * `files.exclude` hides and symbolic links to folders (which could loop),
 * keeping files by ListingBudget (notes and other files are limited apart).
 * Only the notes are statted before the listing returns: the index compares
 * their time and size with its snapshot to reuse their parses. In a code
 * repository the other files are most of the walk, so they are listed with
 * `statPending` and their stats follow in `stats`.
 */
async function listVault(
  root: string,
  limit: number,
  shallow = false,
): Promise<VaultListing> {
  const base = vscode.Uri.parse(root);
  const budget = new ListingBudget(limit);
  const uris = await collectFiles(base, budget, shallow);
  const notes = uris.filter((uri) => isMarkdownPath(uri.path));
  const others = uris.filter((uri) => !isMarkdownPath(uri.path));
  const files = await statAll(base, notes);
  for (const uri of others) {
    const path = relativePath(base, uri);
    if (path !== undefined && !isIgnoredPath(path)) {
      const file = { uri: uri.toString(), path, mtime: 0, size: 0 };
      files.push({ ...file, statPending: true });
    }
  }
  return {
    files,
    partial: budget.isPartial,
    ...(others.length > 0 && { stats: statAll(base, others) }),
  };
}

async function collectFiles(
  base: vscode.Uri,
  budget: ListingBudget,
  shallow: boolean,
): Promise<vscode.Uri[]> {
  const files: vscode.Uri[] = [];
  const folders = [base];
  const isExcluded = filesExcludeMatcher(base);
  while (folders.length > 0 && !budget.isSpent) {
    const batch = folders.splice(0, STAT_CONCURRENCY);
    const listings = await Promise.all(batch.map(readDirectory));
    for (let i = 0; i < batch.length && !budget.isSpent; i++) {
      appendFolderEntries(base, batch[i]!, listings[i]!, {
        shallow,
        budget,
        isExcluded,
        files,
        folders,
      });
    }
  }
  budget.stop(folders.length);
  return files;
}

function appendFolderEntries(
  base: vscode.Uri,
  folder: vscode.Uri,
  entries: readonly [string, vscode.FileType][],
  state: {
    shallow: boolean;
    budget: ListingBudget;
    isExcluded: (uri: vscode.Uri) => boolean;
    files: vscode.Uri[];
    folders: vscode.Uri[];
  },
): void {
  for (const [name, type] of entries) {
    if (state.budget.isSpent) {
      return;
    }
    const uri = vscode.Uri.joinPath(folder, name);
    const relPath = relativePath(base, uri);
    if (
      name.startsWith(".") ||
      name === "node_modules" ||
      (relPath !== undefined && isIgnoredPath(relPath)) ||
      state.isExcluded(uri)
    ) {
      continue;
    }
    const isLink = Boolean(type & vscode.FileType.SymbolicLink);
    if (type & vscode.FileType.Directory) {
      if (!state.shallow && !isLink) {
        state.folders.push(uri);
      }
    } else if (type & vscode.FileType.File && state.budget.admit(uri.path)) {
      state.files.push(uri);
    }
  }
}

/**
 * VS Code's `files.exclude` in the vault's workspace folder: what the
 * Explorer hides (build output, say) is not walked or indexed. Patterns are
 * globs from the workspace folder; one with a `when` clause is not applied.
 */
function filesExcludeMatcher(base: vscode.Uri): (uri: vscode.Uri) => boolean {
  const folder = vscode.workspace.getWorkspaceFolder(base);
  if (!folder) {
    return () => false;
  }
  const patterns = vscode.workspace
    .getConfiguration("files", folder)
    .get<Record<string, unknown>>("exclude", {});
  const tests = Object.entries(patterns)
    .filter(([, isOn]) => isOn === true)
    .map(([glob]) => globToRegExp(glob.replace(/^\/+/, "")));
  const prefix = folder.uri.path.replace(/\/+$/, "") + "/";
  // A file inside an excluded folder is excluded: the walk never enters
  // it, and a file event names the file, so every ancestor is tested.
  return (uri) => {
    if (tests.length === 0 || !uri.path.startsWith(prefix)) {
      return false;
    }
    const segments = uri.path.slice(prefix.length).split("/");
    return segments.some((_, at) => {
      const path = segments.slice(0, at + 1).join("/");
      return tests.some((test) => test.test(path));
    });
  };
}

async function readDirectory(
  folder: vscode.Uri,
): Promise<[string, vscode.FileType][]> {
  try {
    return await vscode.workspace.fs.readDirectory(folder);
  } catch {
    return [];
  }
}

async function statAll(
  base: vscode.Uri,
  uris: vscode.Uri[],
): Promise<ListedFile[]> {
  const files: ListedFile[] = [];
  let next = 0;
  const worker = async () => {
    while (next < uris.length) {
      const file = await listedFile(base, uris[next++]!);
      if (file) {
        files.push(file);
      }
    }
  };
  await Promise.all(Array.from({ length: STAT_CONCURRENCY }, worker));
  return files;
}

async function listedFile(
  base: vscode.Uri,
  uri: vscode.Uri,
): Promise<ListedFile | undefined> {
  const path = relativePath(base, uri);
  if (path === undefined || isIgnoredPath(path)) {
    return undefined;
  }
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (!(stat.type & vscode.FileType.File)) {
      return undefined;
    }
    const { mtime, ctime, size } = stat;
    return { uri: uri.toString(), path, mtime, ctime, size };
  } catch {
    return undefined;
  }
}

/**
 * File events under a vault. VS Code reports a folder by itself when it is
 * created, deleted or renamed, so folder events expand to their files, as
 * many as a listing keeps (`limit`).
 */
function watchVault(
  root: string,
  listener: (event: FileEvent) => void,
  limit = FILE_LIMIT,
  together: Together = (deliver) => deliver(),
): () => void {
  const base = vscode.Uri.parse(root);
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(base, "**/*"),
  );
  const created = async (uri: vscode.Uri, type: "create" | "change") => {
    // Read per event: files.exclude can change while the vault is watched.
    if (filesExcludeMatcher(base)(uri)) {
      return;
    }
    const { files } = await filesAt(base, uri, limit);
    together(() => {
      for (const file of files) {
        listener({ type, file });
      }
    });
  };
  const subscriptions = [
    watcher,
    watcher.onDidCreate((uri) => void created(uri, "create")),
    watcher.onDidChange((uri) => void created(uri, "change")),
    watcher.onDidDelete((uri) => {
      const path = relativePath(base, uri);
      if (path !== undefined) {
        listener({ type: "delete", path });
      }
    }),
    vscode.workspace.onDidRenameFiles((event) => {
      for (const { oldUri, newUri } of event.files) {
        void renamed({ base, oldUri, newUri, limit, together }, listener);
      }
    }),
  ];
  return () => {
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  };
}

/**
 * Changes directly in a folder outside the workspace, for a loose note's
 * listing. `*` is not recursive: a home or temporary folder is not walked.
 */
function watchFolder(folder: string, listener: () => void): () => void {
  const base = vscode.Uri.parse(folder);
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(base, "*"),
  );
  const subscriptions = [
    watcher,
    watcher.onDidCreate(() => listener()),
    watcher.onDidChange(() => listener()),
    watcher.onDidDelete(() => listener()),
  ];
  return () => {
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  };
}

/**
 * The files at a URI: the file itself, or the files of a folder as a
 * listing keeps them (`limit`: a huge folder must not flood the index).
 */
async function filesAt(
  base: vscode.Uri,
  uri: vscode.Uri,
  limit: number,
): Promise<{ files: ListedFile[]; isPartial: boolean }> {
  const file = await listedFile(base, uri);
  if (file) {
    return { files: [file], isPartial: false };
  }
  const path = relativePath(base, uri);
  if (path === undefined || isIgnoredPath(path)) {
    return { files: [], isPartial: false };
  }
  const budget = new ListingBudget(limit);
  const files = await statAll(base, await collectFiles(uri, budget, false));
  return { files, isPartial: budget.isPartial };
}

async function renamed(
  { base, oldUri, newUri, limit, together }: RenamedUris,
  listener: (event: FileEvent) => void,
): Promise<void> {
  const oldPath = relativePath(base, oldUri);
  const newPath = relativePath(base, newUri);
  if (oldPath === undefined || newPath === undefined) {
    return;
  }
  const { files, isPartial } = await filesAt(base, newUri, limit);
  together(() => {
    for (const file of files) {
      const suffix = file.path.slice(newPath.length);
      listener({ type: "rename", oldPath: oldPath + suffix, file });
    }
    // The files past the limit moved too: what the index still has under the
    // old folder is gone, and nothing else would tell it.
    if (isPartial) {
      listener({ type: "delete", path: oldPath });
    }
  });
}

interface RenamedUris {
  base: vscode.Uri;
  oldUri: vscode.Uri;
  newUri: vscode.Uri;
  limit: number;
  together: Together;
}

type Together = (deliver: () => void) => void;

/** A folder of JSON files per vault in the workspace's extension storage. */
function snapshotStore(
  storage: vscode.Uri | undefined,
  root: string,
): SnapshotStore | undefined {
  if (!storage) {
    return undefined;
  }
  const id = createHash("sha256").update(root).digest("hex").slice(0, 16);
  const folder = vscode.Uri.joinPath(storage, "vault-index", id);
  return {
    async read(name) {
      try {
        const file = vscode.Uri.joinPath(folder, `${name}.json`);
        return new TextDecoder().decode(
          await vscode.workspace.fs.readFile(file),
        );
      } catch {
        return undefined;
      }
    },
    async write(name, text) {
      // Write beside the file, then rename, so a crash never leaves half a file.
      const file = vscode.Uri.joinPath(folder, `${name}.json`);
      const temporary = vscode.Uri.joinPath(folder, `${name}.json.tmp`);
      await vscode.workspace.fs.createDirectory(folder);
      await vscode.workspace.fs.writeFile(
        temporary,
        new TextEncoder().encode(text),
      );
      await vscode.workspace.fs.rename(temporary, file, { overwrite: true });
    },
  };
}
