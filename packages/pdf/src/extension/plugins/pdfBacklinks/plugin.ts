import { createHash } from "node:crypto";
import * as vscode from "vscode";
import type { Context, Plugin } from "@workshop/core";
import { isTrustedBacklinkNoteUri } from "../../../shared/backlink-note-uri";
import {
  MARKDOWN_GLOB,
  hiddenByExclude,
  inDependencyFolder,
  isMarkdownPath,
  scanExclude,
} from "../../../shared/markdown-scan";
import { PdfBacklinkIndex } from "../../../shared/pdf-backlink-index";
import { backlinkLookup, type BacklinkLookup } from "./lookup";
import {
  isWorkspaceFile,
  workspaceLocation,
  VaultLocations,
} from "../../workspace-files";
import type { PdfPanel } from "../pdf/panel";
import type { PdfPanels } from "../pdf/panels";
import type {} from "../services";
import manifest from "./manifest";
import { NoteReads, NoteRevisions } from "./note-reads";

const SCAN_CHUNK = 40;

/** Changes to notes that come together (a save, a checkout) make one push. */
const PUSH_DELAY_MS = 250;

/** Read open Markdown vaults on demand. A PDF-only vault uses the bounded scanner. */
export const pdfBacklinksPlugin: Plugin = {
  name: manifest.id,
  inject: { required: ["pdfPanels", "pdfVaults"] },
  provides: ["pdfBacklinkIndex"],
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const locations = new VaultLocations();
    const pushSoon = debounced(ctx, () => pushAll(), PUSH_DELAY_MS);
    const discover = lazyScanner(ctx, locations, pushSoon);
    const index = backlinkLookup(locations, ctx.pdfVaults, discover);
    ctx.provide("pdfBacklinkIndex", index);
    wireOpenBacklinkNote(ctx, panels);
    const pushAll = wirePanelPush(ctx, panels, index);
    ctx.effect(() =>
      ctx.pdfVaults.onChange(() => {
        if (panels.all.length) {
          pushSoon();
        }
      }),
    );
    ctx.own(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        locations.clear();
        // Let the scanner evict notes from former owners before looking up the new roots.
        void Promise.resolve().then(pushAll);
      }),
      "workspace folders listener",
    );
  },
};

function lazyScanner(
  ctx: Context,
  locations: VaultLocations,
  onProgress: () => void,
) {
  const index = new PdfBacklinkIndex();
  let cancelled = false;
  let target: ScanTarget | undefined;
  ctx.own(
    {
      dispose: () => {
        cancelled = true;
        target?.reads.stop();
        index.clear();
      },
    },
    "index lifetime",
  );
  return (root: string) => {
    if (cancelled) {
      return index;
    }
    if (!target) {
      target = {
        index,
        locations,
        indexed: new Map(),
        roots: new Set(),
        revisions: new NoteRevisions(),
        isCancelled: () => cancelled,
        onProgress,
        reads: new NoteReads(SCAN_CHUNK),
      };
      wireMarkdownListeners(ctx, target);
      watchWorkspaceFolders(ctx, target);
    }
    if (root) {
      scanOnce(target, vscode.Uri.parse(root));
    } else {
      target.external = true;
      // An absolute link to an external PDF can come from any folder.
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        scanOnce(target, folder.uri);
      }
    }
    return index;
  };
}

/** `run` after `delayMs` of quiet; never after the plugin stops. */
function debounced(ctx: Context, run: () => void, delayMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  ctx.own({ dispose: () => clearTimeout(timer) }, "push timer");
  return () => {
    clearTimeout(timer);
    timer = setTimeout(run, delayMs);
  };
}

function wireOpenBacklinkNote(ctx: Context, panels: PdfPanels): void {
  ctx.own(
    panels.handle("openBacklinkNote", async (_panel, message) => {
      let uri: vscode.Uri;
      try {
        uri = vscode.Uri.parse(message.noteUri, true);
      } catch {
        return;
      }
      if (
        !isTrustedBacklinkNoteUri({
          noteUri: message.noteUri,
          scheme: uri.scheme,
          path: uri.path,
          inWorkspace: vscode.workspace.getWorkspaceFolder(uri) !== undefined,
        })
      ) {
        console.warn(`[pdfBacklinks] refused openBacklinkNote (${uri.scheme})`);
        return;
      }
      const document = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(document);
      const position = document.positionAt(message.linkOffset);
      editor.selection = new vscode.Selection(position, position);
      editor.revealRange(
        new vscode.Range(position, position),
        vscode.TextEditorRevealType.InCenterIfOutsideViewport,
      );
    }),
    "open backlink note",
  );
}

function wirePanelPush(
  ctx: Context,
  panels: PdfPanels,
  index: BacklinkLookup,
): () => void {
  // The vault-root file is looked up on disk, so a push finishes later. An
  // older push must not overwrite a newer one (a note saved meanwhile), nor
  // post to a viewer that has closed or after the plugin has stopped.
  const generations = new WeakMap<PdfPanel, number>();
  let stopped = false;
  ctx.own(
    {
      dispose: () => {
        stopped = true;
      },
    },
    "push lifetime",
  );
  const pushPanel = (panel: PdfPanel): void => {
    const generation = (generations.get(panel) ?? 0) + 1;
    generations.set(panel, generation);
    void index
      .hitsFor(workspaceLocation(panel.uri), isWorkspaceFile)
      .then((hits) => {
        const isCurrent =
          generations.get(panel) === generation &&
          !stopped &&
          panels.all.includes(panel);
        if (isCurrent) {
          panel.backlinks.set(hits);
        }
      })
      .catch((error) => ctx.logger.warn("Could not load PDF backlinks", error));
  };
  const pushAll = (): void => {
    if (stopped) {
      return;
    }
    for (const panel of panels.all) {
      pushPanel(panel);
    }
  };
  pushAll();
  ctx.own(panels.onDidOpen(pushPanel), "open listener");
  return pushAll;
}

/**
 * The notes as last indexed, by URI: a fingerprint of their folder and
 * text. A save is reported twice (the save itself, then the file watcher's
 * change), and only the first is indexed.
 */
type Indexed = Map<string, { folder: string; workspace: string; hash: string }>;

/** Both saved text and bytes from disk must still be current after marker checks. */
async function indexNote(
  target: ScanTarget,
  uri: vscode.Uri,
  workspace: string | undefined,
  saved?: string,
): Promise<boolean> {
  const key = uri.toString();
  const revision = target.revisions.next(key);
  const { folder, path } = await target.locations.of(uri);
  if (target.isCancelled() || (!target.roots.has(folder) && !target.external)) {
    return false;
  }
  const text =
    saved ??
    new TextDecoder("utf8").decode(await vscode.workspace.fs.readFile(uri));
  if (
    target.isCancelled() ||
    workspaceFolderKey(uri) !== workspace ||
    !target.revisions.isCurrent(key, revision)
  ) {
    return false;
  }
  const hash = createHash("sha256").update(text).digest("base64");
  const previous = target.indexed.get(key);
  if (previous?.folder === folder && previous.hash === hash) {
    return false;
  }
  target.indexed.set(key, { folder, workspace: workspace ?? "", hash });
  const linked = target.index.hasLinks(key);
  target.index.replaceNote(key, path, text, folder);
  return linked || target.index.hasLinks(key);
}

/**
 * A read is for a note as it sits in one folder. The same note read for a
 * folder it has since left is a different read, not a share of this one.
 */
function readKey(folder: string | undefined, uri: vscode.Uri): string {
  return `${folder ?? ""}\n${uri.toString()}`;
}

function workspaceFolderKey(uri: vscode.Uri): string | undefined {
  return vscode.workspace.getWorkspaceFolder(uri)?.uri.toString();
}

function wireMarkdownListeners(ctx: Context, target: ScanTarget): void {
  const { index, indexed, isCancelled, onProgress: push } = target;
  ctx.own({ dispose: () => indexed.clear() }, "indexed notes");
  ctx.own(
    vscode.workspace.onDidSaveTextDocument(async (document) => {
      if (isCancelled() || !shouldIndexNote(document.uri, indexed)) {
        return;
      }
      if (
        await indexNote(
          target,
          document.uri,
          workspaceFolderKey(document.uri),
          document.getText(),
        )
      ) {
        push();
      }
    }),
    "save listener",
  );

  const watcher = vscode.workspace.createFileSystemWatcher(MARKDOWN_GLOB);
  ctx.own(watcher, "markdown watcher");
  const ingestUri = async (uri: vscode.Uri): Promise<void> => {
    if (isCancelled() || !shouldIndexNote(uri, indexed)) {
      return;
    }
    const folder = workspaceFolderKey(uri);
    if (
      await target.reads.read(readKey(folder, uri), () =>
        indexNote(target, uri, folder),
      )
    ) {
      push();
    }
  };
  ctx.own(
    watcher.onDidCreate((uri) => void ingestUri(uri)),
    "create listener",
  );
  ctx.own(
    watcher.onDidChange((uri) => void ingestUri(uri)),
    "change listener",
  );
  ctx.own(
    watcher.onDidDelete((uri) => {
      if (isCancelled() || !isMarkdownUri(uri)) {
        return;
      }
      const key = uri.toString();
      target.revisions.retire(key);
      indexed.delete(key);
      if (index.hasLinks(key)) {
        index.removeNote(key);
        push();
      }
    }),
    "delete listener",
  );
}

function isMarkdownUri(uri: vscode.Uri): boolean {
  return isMarkdownPath(uri.path);
}

/** Exclusions apply only to discovery. */
function shouldIndexNote(uri: vscode.Uri, indexed: Indexed): boolean {
  if (indexed.has(uri.toString())) {
    return true;
  }
  if (!isMarkdownUri(uri)) {
    return false;
  }
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder) {
    return true;
  }
  const relative = vscode.workspace
    .asRelativePath(uri, false)
    .replaceAll("\\", "/");
  return (
    !inDependencyFolder(relative) &&
    !hiddenByExclude(
      relative,
      vscode.workspace.getConfiguration("files", folder.uri).get("exclude"),
    )
  );
}

/** Workspace changes can move notes between roots. The next lookup discovers
 * only the roots still in use and drops any reads from a former owner. */
function watchWorkspaceFolders(ctx: Context, target: ScanTarget): void {
  ctx.own(
    vscode.workspace.onDidChangeWorkspaceFolders(({ removed }) => {
      for (const [key, previous] of target.indexed) {
        const owner = workspaceFolderKey(vscode.Uri.parse(key));
        if ((owner ?? "") !== previous.workspace) {
          target.revisions.retire(key);
          target.indexed.delete(key);
          target.index.removeNote(key);
        }
      }
      for (const folder of removed) {
        for (const root of target.roots) {
          if (
            root.startsWith(folder.uri.toString() + "/") ||
            folder.uri.toString() === root ||
            folder.uri.toString().startsWith(root + "/")
          ) {
            target.roots.delete(root);
          }
        }
      }
    }),
    "scan ownership",
  );
}

function scanOnce(target: ScanTarget, root: vscode.Uri): void {
  const key = root.toString();
  const folder = vscode.workspace.getWorkspaceFolder(root);
  if (folder && !target.roots.has(key)) {
    target.roots.add(key);
    void idleScan(target, folder, root);
  }
}

interface ScanTarget {
  locations: VaultLocations;
  roots: Set<string>;
  external?: boolean;
  index: PdfBacklinkIndex;
  indexed: Indexed;
  revisions: NoteRevisions;
  isCancelled: () => boolean;
  onProgress: () => void;
  /** Note reads of the scan and the watcher, at most SCAN_CHUNK at a time. */
  reads: NoteReads;
}

/** Scan the Markdown of one folder in chunks so activation stays responsive. */
async function idleScan(
  target: ScanTarget,
  folder: vscode.WorkspaceFolder,
  root: vscode.Uri,
): Promise<void> {
  let files: vscode.Uri[];
  try {
    files = await vscode.workspace.findFiles(
      new vscode.RelativePattern(root, MARKDOWN_GLOB),
      scanExclude(
        vscode.workspace.getConfiguration("files", folder.uri).get("exclude"),
      ),
    );
  } catch {
    return;
  }
  const key = folder.uri.toString();
  for (let i = 0; i < files.length; i += SCAN_CHUNK) {
    if (target.isCancelled()) {
      return;
    }
    const chunk = files
      .slice(i, i + SCAN_CHUNK)
      .filter((uri) => isMarkdownUri(uri) && workspaceFolderKey(uri) === key);
    const changed = await Promise.all(
      chunk.map((uri) =>
        target.reads.read(readKey(key, uri), () => indexNote(target, uri, key)),
      ),
    );
    if (changed.some(Boolean)) {
      target.onProgress();
    }
    await yieldIdle();
  }
}

function yieldIdle(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}
