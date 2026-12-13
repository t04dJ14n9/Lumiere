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
import { isWorkspaceFile, workspaceLocation } from "../../workspace-files";
import type { PdfPanel } from "../pdf/panel";
import type { PdfPanels } from "../pdf/panels";
import type {} from "../services";
import manifest from "./manifest";
import { NoteReads } from "./note-reads";

const SCAN_CHUNK = 40;

/** Changes to notes that come together (a save, a checkout) make one push. */
const PUSH_DELAY_MS = 250;

/**
 * Derived vault index of Markdown → PDF deep links. From the first PDF
 * opened in the window (the extension also activates for Markdown alone,
 * whose readers need none of it), idle-scans every Markdown note, refreshes
 * on save/create/delete, and pushes per-PDF hits to open viewers. The index
 * is never written to disk.
 */
export const pdfBacklinksPlugin: Plugin = {
  name: manifest.id,
  inject: { required: ["pdfPanels"] },
  provides: ["pdfBacklinkIndex"],
  apply(ctx) {
    const panels = ctx.pdfPanels;
    const index = new PdfBacklinkIndex();
    ctx.provide("pdfBacklinkIndex", index);

    let cancelled = false;
    ctx.own(
      {
        dispose: () => {
          cancelled = true;
          index.clear();
        },
      },
      "index lifetime",
    );

    wireOpenBacklinkNote(ctx, panels);
    const pushAll = wirePanelPush(ctx, panels, index);
    const pushSoon = debounced(ctx, pushAll, PUSH_DELAY_MS);
    startOnFirstPdf(ctx, panels, () => {
      if (cancelled) {
        return;
      }
      const reads = new NoteReads(SCAN_CHUNK);
      ctx.own({ dispose: () => reads.stop() }, "note reads");
      const target: ScanTarget = {
        index,
        indexed: new Map(),
        revisions: new NoteRevisions(),
        isCancelled: () => cancelled,
        onProgress: pushSoon,
        reads,
      };
      wireMarkdownListeners(ctx, target);
      watchWorkspaceFolders(ctx, target);
    });
  },
};

/** Run `start` once, when a PDF is open: now, or when the first one opens. */
function startOnFirstPdf(
  ctx: Context,
  panels: PdfPanels,
  start: () => void,
): void {
  if (panels.all.length > 0) {
    start();
    return;
  }
  let started = false;
  ctx.own(
    panels.onDidOpen(() => {
      if (!started) {
        started = true;
        start();
      }
    }),
    "first open listener",
  );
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
  index: PdfBacklinkIndex,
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
      });
  };
  const pushAll = (): void => {
    for (const panel of panels.all) {
      pushPanel(panel);
    }
  };
  for (const panel of panels.all) {
    pushPanel(panel);
  }
  ctx.own(panels.onDidOpen(pushPanel), "open listener");
  return pushAll;
}

/**
 * The notes as last indexed, by URI: a fingerprint of their folder and
 * text. A save is reported twice (the save itself, then the file watcher's
 * change), and only the first is indexed.
 */
type Indexed = Map<string, { folder: string; hash: string }>;

/**
 * Index a note's links, under its workspace folder (`workspaceLocation`).
 * Returns whether the open viewers need a push: the note's text changed and
 * it links, or linked, to a PDF.
 */
function indexNote(
  index: PdfBacklinkIndex,
  indexed: Indexed,
  uri: vscode.Uri,
  text: string,
): boolean {
  const { folder, path } = workspaceLocation(uri);
  const key = uri.toString();
  const hash = createHash("sha256").update(text).digest("base64");
  const previous = indexed.get(key);
  if (previous?.folder === folder && previous.hash === hash) {
    return false;
  }
  indexed.set(key, { folder, hash });
  const linked = index.hasLinks(key);
  index.replaceNote(key, path, text, folder);
  return linked || index.hasLinks(key);
}

async function readAndIndexNote(
  target: ScanTarget,
  uri: vscode.Uri,
  folder: string | undefined,
): Promise<boolean> {
  const key = uri.toString();
  const revision = target.revisions.next(key);
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (
      target.isCancelled() ||
      workspaceFolderKey(uri) !== folder ||
      !target.revisions.isCurrent(key, revision)
    ) {
      return false;
    }
    return indexNote(
      target.index,
      target.indexed,
      uri,
      new TextDecoder("utf8").decode(bytes),
    );
  } catch {
    return false;
  }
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
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (isCancelled() || !shouldIndexNote(document.uri, indexed)) {
        return;
      }
      target.revisions.next(document.uri.toString());
      if (indexNote(index, indexed, document.uri, document.getText())) {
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
        readAndIndexNote(target, uri, folder),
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

/**
 * The notes of workspace folders, one search per folder because
 * `files.exclude` is set per folder (see `scanExclude`).
 */
function watchWorkspaceFolders(ctx: Context, target: ScanTarget): void {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    void idleScan(target, folder);
  }
  ctx.own(
    vscode.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
      // VS Code assigns a note to its innermost workspace folder.
      for (const [key, previous] of target.indexed) {
        const owner = workspaceFolderKey(vscode.Uri.parse(key));
        if ((owner ?? "") !== previous.folder) {
          target.revisions.retire(key);
          target.indexed.delete(key);
          target.index.removeNote(key);
        }
      }
      const changed = new Set(added);
      for (const folder of removed) {
        const enclosing = vscode.workspace.getWorkspaceFolder(folder.uri);
        if (enclosing) {
          changed.add(enclosing);
        }
      }
      for (const folder of changed) {
        void idleScan(target, folder);
      }
      target.onProgress();
    }),
    "workspace folders listener",
  );
}

/**
 * The newest revision of each note. A save, a change, a read that starts and
 * a delete each take a new one from one counter. A read whose revision is no
 * longer the note's newest is stale: the note was saved, changed or deleted
 * after the read began, and the bytes it holds may be older than what is
 * indexed. Revisions never repeat, so a deleted note that is created again is
 * not matched by an older read either.
 */
class NoteRevisions {
  private clock = 0;
  private readonly newest = new Map<string, number>();

  next(key: string): number {
    const revision = ++this.clock;
    this.newest.set(key, revision);
    return revision;
  }

  isCurrent(key: string, revision: number): boolean {
    return this.newest.get(key) === revision;
  }

  /** The note was deleted or changed owner: every read still in flight is stale. */
  retire(key: string): void {
    this.newest.delete(key);
  }
}

interface ScanTarget {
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
): Promise<void> {
  let files: vscode.Uri[];
  try {
    files = await vscode.workspace.findFiles(
      new vscode.RelativePattern(folder, MARKDOWN_GLOB),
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
        target.reads.read(readKey(key, uri), () =>
          readAndIndexNote(target, uri, key),
        ),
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
