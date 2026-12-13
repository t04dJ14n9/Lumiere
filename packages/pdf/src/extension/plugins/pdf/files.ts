import { hashInSlices } from "../../../host/pdf-hash";
import {
  replaceAnnotations,
  replaceLocalAnnotations,
} from "../../../host/conditional-annotation-write";
import { randomBytes } from "node:crypto";
import { realpath } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { t } from "@workshop/l10n";
import type { PdfAnnotationFiles, PdfFiles } from "../../../shared/host";
import { bookmarkStoreName } from "../../../shared/bookmarks";
import {
  annotationFolder,
  annotationStoreName,
} from "../../../shared/annotation-store";
import type { PdfFile } from "../../../shared/pdf-backlink-index";
import { writeAtomicFile } from "../../../host/atomic-write";
import { isProtectedPdf, PROTECTED_FOLDERS } from "../../protected-folders";

/**
 * PDF files through VS Code's file system, so remote and virtual files open
 * too. Size, hash and annotation files are all there, for the code that
 * needs them without a viewer (the agent bridge).
 */
export const vscodePdfFiles: PdfFiles &
  Required<Pick<PdfFiles, "size" | "hash" | "annotations">> = {
  read: (uri) =>
    Promise.resolve(vscode.workspace.fs.readFile(vscode.Uri.parse(uri))),
  watch: (uri, onChange) => watchFile(vscode.Uri.parse(uri), onChange),
  displayPath: (uri) => displayPath(vscode.Uri.parse(uri)),
  size: async (uri) =>
    (await vscode.workspace.fs.stat(vscode.Uri.parse(uri))).size,
  hash: async (uri) => {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.parse(uri));
    return hashInSlices(bytes);
  },
  writeAtomic: async (uri, bytes, sha256) => {
    const parsed = vscode.Uri.parse(uri);
    if (parsed.scheme !== "file") {
      throw new Error(t("In-place annotation save requires a local file URI"));
    }
    // Checked here as well as in the command: this is the last step before
    // the disk, whatever asked for the write. A link is checked by the file
    // the write reaches too.
    const target = await realPathOf(parsed.fsPath);
    if (isProtectedPdf(parsed) || isProtectedPdf(vscode.Uri.file(target))) {
      throw new Error(
        t(
          "{0} is in a protected folder ({1}), so Lumiere does not write it",
          displayPath(parsed),
          PROTECTED_FOLDERS,
        ),
      );
    }
    return writeAtomicFile(parsed.fsPath, bytes, sha256);
  },
  annotations: sidecarFiles(annotationStoreName, "annotations"),
  bookmarks: sidecarFiles(bookmarkStoreName, "bookmarks"),
};

/**
 * The files Lumiere keeps about a PDF outside it: one per content hash in
 * the annotations folder, named by `nameOf`. Writes are whole and atomic.
 */
function sidecarFiles(
  nameOf: (sha256: string) => string,
  kind: "annotations" | "bookmarks",
): PdfAnnotationFiles {
  const fileOf = (uri: string, sha256: string) =>
    sidecarFile(vscode.Uri.parse(uri), nameOf(sha256));
  return {
    read: async (uri, sha256) => {
      const file = fileOf(uri, sha256);
      return file ? readText(file) : undefined;
    },
    write: async (uri, sha256, text) => {
      const file = fileOf(uri, sha256);
      if (!file) {
        throw new Error(noFolderMessage(kind));
      }
      if (text === undefined) {
        await vscode.workspace.fs
          .delete(file)
          .then(undefined, (error: unknown) => {
            if (!isNotFound(error)) {
              throw error;
            }
          });
        return;
      }
      // Saving after every change: leave the file alone when nothing changed.
      if ((await readText(file)) === text) {
        return;
      }
      const folder = vscode.Uri.joinPath(file, "..");
      await vscode.workspace.fs.createDirectory(folder);
      const temp = vscode.Uri.joinPath(
        folder,
        `.${path.posix.basename(file.path)}.${randomBytes(8).toString("hex")}.tmp`,
      );
      await vscode.workspace.fs.writeFile(temp, new TextEncoder().encode(text));
      await vscode.workspace.fs.rename(temp, file, { overwrite: true });
    },
    replace: async (uri, sha256, change) => {
      const file = fileOf(uri, sha256);
      if (!file) {
        throw new Error(noFolderMessage(kind));
      }
      return file.scheme === "file"
        ? replaceLocalAnnotations(file.fsPath, change)
        : replaceRemoteAnnotations(file, change);
    },
    key: (uri, sha256) => fileOf(uri, sha256)?.toString() ?? sha256,
    // Another VS Code window has its own extension host: only the disk
    // tells this one that it saved the file.
    watch: (uri, sha256, onChange) => {
      const file = fileOf(uri, sha256);
      return file ? watchFile(file, onChange) : () => undefined;
    },
  };
}

/** Use the provider's no-overwrite rename to publish the lock. */
function replaceRemoteAnnotations(
  file: vscode.Uri,
  change: { disk: string | undefined; written: string | undefined },
): Promise<boolean> {
  const folder = vscode.Uri.joinPath(file, "..");
  const uri = (relative: string) => vscode.Uri.joinPath(folder, relative);
  const fs = vscode.workspace.fs;
  return replaceAnnotations(
    {
      mkdir: (p) => fs.createDirectory(uri(p)),
      read: (p) => fs.readFile(uri(p)),
      write: (p, bytes) => fs.writeFile(uri(p), bytes),
      move: (from, to, overwrite) =>
        fs.rename(uri(from), uri(to), { overwrite }),
      remove: (p, recursive) => fs.delete(uri(p), { recursive }),
      names: async (p) =>
        (await fs.readDirectory(uri(p))).map(([name]) => name),
      stat: async (p) => {
        const stat = await fs.stat(uri(p));
        return {
          directory: stat.type === vscode.FileType.Directory,
          mtime: stat.mtime,
        };
      },
      missing: isNotFound,
    },
    path.posix.basename(file.path),
    change,
  );
}

function noFolderMessage(kind: "annotations" | "bookmarks"): string {
  return kind === "annotations"
    ? t("There is no folder to keep this PDF's annotations in")
    : t("There is no folder to keep this PDF's bookmarks in");
}

/**
 * Where the file `name` about a PDF is kept (its annotations, its
 * bookmarks), as `lumiere.pdf.annotations.folder` says: by default under the
 * PDF's workspace folder, else (a local file outside every folder) the home
 * folder. Never beside the PDF, which may sit among sources that must not
 * change.
 */
function sidecarFile(pdf: vscode.Uri, name: string): vscode.Uri | undefined {
  const folder = annotationFolder(
    vscode.workspace
      .getConfiguration("lumiere.pdf.annotations", pdf)
      .get<unknown>("folder"),
  );
  if (folder.from === "absolute") {
    return vscode.Uri.joinPath(vscode.Uri.file(folder.path), name);
  }
  const home =
    pdf.scheme === "file" ? vscode.Uri.file(os.homedir()) : undefined;
  const root =
    folder.from === "home"
      ? home
      : (vscode.workspace.getWorkspaceFolder(pdf)?.uri ?? home);
  return root ? vscode.Uri.joinPath(root, ...folder.segments, name) : undefined;
}

async function readText(file: vscode.Uri): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(file));
  } catch (error) {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  }
}

/** The file a write reaches: a symbolic link's target, else the path itself. */
async function realPathOf(file: string): Promise<string> {
  return realpath(file).catch(() => file);
}

function isNotFound(error: unknown): boolean {
  return (
    error instanceof vscode.FileSystemError && error.code === "FileNotFound"
  );
}

/**
 * Watch the folder's files and pick this one: a pattern is a glob, so the
 * name itself as the pattern never matches `Smith [2020].pdf`. A delete
 * counts too: an atomic replace may arrive as one, and a PDF really
 * deleted then fails its reload and says so, rather than showing the old
 * bytes as if nothing happened.
 */
function watchFile(uri: vscode.Uri, onChange: () => void): () => void {
  if (uri.scheme !== "file") {
    return () => undefined;
  }
  const folder = path.dirname(uri.fsPath);
  const name = path.basename(uri.fsPath);
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(folder), "*"),
  );
  const ifThisFile = (changed: vscode.Uri): void => {
    if (
      changed.scheme === "file" &&
      path.basename(changed.fsPath) === name &&
      path.dirname(changed.fsPath) === folder
    ) {
      onChange();
    }
  };
  const subscriptions = [
    watcher.onDidChange(ifThisFile),
    watcher.onDidCreate(ifThisFile),
    watcher.onDidDelete(ifThisFile),
  ];
  return () => {
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
    watcher.dispose();
  };
}

/** The path agents should use: workspace-relative when possible. */
export function displayPath(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false).replaceAll("\\", "/");
}

/**
 * Where a file is for the backlink index: its workspace folder, and its path
 * in it (`displayPath`). That path alone names two files in a multi-root
 * workspace whose folders both hold `papers/a.pdf`. A file outside every
 * folder has no folder (`""`) and its absolute path.
 */
export function workspaceLocation(uri: vscode.Uri): PdfFile {
  return {
    folder: vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() ?? "",
    path: displayPath(uri),
  };
}

/** Whether the folder holds a file at `path`; anything else (even an error) is no. */
export async function isWorkspaceFile(file: PdfFile): Promise<boolean> {
  if (!file.folder) {
    return false;
  }
  try {
    const stat = await vscode.workspace.fs.stat(
      vscode.Uri.joinPath(vscode.Uri.parse(file.folder), file.path),
    );
    return (stat.type & vscode.FileType.File) !== 0;
  } catch {
    return false;
  }
}
