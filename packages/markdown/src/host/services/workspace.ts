import { constants } from "node:fs";
import { access } from "node:fs/promises";
import * as vscode from "vscode";
import type {
  Extensions,
  HostWorkspace,
  WorkspaceStorage,
} from "../../shared/host";
import { nodeWorkerLauncher } from "../node-workers";
import { workersFolder } from "../running-extension";
import { realContains } from "../real-contains";
import { createWorkspaceFiles } from "../workspace-files";

export function createHostWorkspace(): HostWorkspace {
  return {
    folders: () =>
      (vscode.workspace.workspaceFolders ?? []).map((folder) =>
        folder.uri.toString(),
      ),
    onDidChangeFolders(listener) {
      const subscription =
        vscode.workspace.onDidChangeWorkspaceFolders(listener);
      return () => subscription.dispose();
    },
    isTrusted: () => vscode.workspace.isTrusted,
    onDidGrantTrust: (listener) => {
      const subscription = vscode.workspace.onDidGrantWorkspaceTrust(listener);
      return () => subscription.dispose();
    },
    read: async (uri) => vscode.workspace.fs.readFile(vscode.Uri.parse(uri)),
    async stat(uri) {
      const info = await vscode.workspace.fs.stat(vscode.Uri.parse(uri));
      return {
        mtime: info.mtime,
        symbolicLink: Boolean(info.type & vscode.FileType.SymbolicLink),
      };
    },
    isWritable,
    realContains,
    watch: watchFile,
    files: createWorkspaceFiles(),
    revealTextEditor,
  };
}

/** The extension's workspace state (a VS Code Memento). */
export function createWorkspaceStorage(
  memento: vscode.Memento,
): WorkspaceStorage {
  return {
    get: (key, fallback) => memento.get(key, fallback),
    update: (key, value) => memento.update(key, value),
  };
}

export function createExtensions(extensionUri: vscode.Uri): Extensions {
  return {
    isInstalled: (id) => Boolean(vscode.extensions.getExtension(id)),
    workers: nodeWorkerLauncher(workersFolder(extensionUri)),
  };
}

async function isWritable(uri: string): Promise<boolean> {
  const target = vscode.Uri.parse(uri);
  if (vscode.workspace.fs.isWritableFileSystem(target.scheme) === false) {
    return false;
  }
  const { permissions } = await vscode.workspace.fs.stat(target);
  if ((permissions ?? 0) & vscode.FilePermission.Readonly) {
    return false;
  }
  // VS Code does not report a file's own write permission.
  return target.scheme !== "file"
    ? true
    : access(target.fsPath, constants.W_OK).then(
        () => true,
        () => false,
      );
}

/** Changes to one file, through a watcher on its folder. */
function watchFile(uri: string, listener: () => void): () => void {
  const target = vscode.Uri.parse(uri);
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.joinPath(target, ".."), "*"),
  );
  const changed = (file: vscode.Uri) => {
    if (file.toString() === target.toString()) {
      listener();
    }
  };
  const subscriptions = [
    watcher,
    watcher.onDidCreate(changed),
    watcher.onDidChange(changed),
    watcher.onDidDelete(changed),
  ];
  return () => subscriptions.forEach((subscription) => subscription.dispose());
}

async function revealTextEditor(uri: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument(
    vscode.Uri.parse(uri),
  );
  await vscode.window.showTextDocument(document, {
    viewColumn: vscode.ViewColumn.Beside,
    preview: true,
    preserveFocus: false,
  });
}
