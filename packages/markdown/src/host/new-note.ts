/**
 * Makes the note a link names when there is none: where it goes and what it
 * starts with, which is the template the `files.newNoteTemplate` setting
 * names (Obsidian's Default template for new notes).
 */
import * as vscode from "vscode";
import type { Logger } from "@workshop/core";
import { t } from "@workshop/l10n";
import { newNoteText } from "../markdown/templates";
import type { NavigationIntent } from "../shared/host";
import {
  creationLocation,
  followsNewNoteFolder,
  type LinkFolder,
} from "../shared/link-location";
import { contributionId } from "../shared/setting-schema";
import { isMarkdownPath } from "../shared/vault-path";
import { contained } from "./navigation-containment";
import { openSettingsEditor } from "./settings-editor";
import { createWorkspaceFiles } from "./workspace-files";

export async function createNote({
  base,
  sourceUri,
  link,
  folder,
  template,
  isTemplateFromVault,
  logger,
  intent,
}: {
  base: vscode.Uri;
  sourceUri: vscode.Uri;
  link: string;
  /** The `files.newNoteFolder` setting. */
  folder: string;
  /** The `files.newNoteTemplate` setting. */
  template: string;
  /** Whether the vault's app.json names it, VS Code's settings not doing so. */
  isTemplateFromVault: () => boolean;
  logger: Logger;
  intent?: NavigationIntent;
}): Promise<string | undefined> {
  const place = creationLocation(link);
  let uri = inFolder(place.folder, place.relative, { base, sourceUri });
  // Basename-only links respect newNoteFolder; a path with folders (or a
  // leading "/") creates at the place it names, not under that setting.
  if (followsNewNoteFolder(link)) {
    const parent =
      folder === "."
        ? sourceFolderOf(sourceUri)
        : vscode.Uri.joinPath(base, folder);
    uri = vscode.Uri.joinPath(parent, link);
  }
  // As Obsidian, a link to a base or a canvas makes that file, empty.
  const isBaseOrCanvas = /\.(base|canvas)$/i.test(uri.path);
  if (!isBaseOrCanvas && !isMarkdownPath(uri.path)) {
    uri = uri.with({ path: uri.path + ".md" });
  }
  await contained(base, uri);
  // The index may not yet list a note that another program has just written.
  // It is opened as it is, with nothing to say about the template.
  if (await isThere(uri)) {
    return intent?.token.cancelled ? undefined : uri.toString();
  }
  // Read before the note exists, so a note can never be its own template.
  const { contents, missing } = isBaseOrCanvas
    ? {}
    : await readTemplate(base, template, logger);
  if (intent?.token.cancelled) {
    return undefined;
  }
  const edit = new vscode.WorkspaceEdit();
  // The text goes in with the creation: the note opens saved, and undo in it
  // cannot empty it.
  edit.createFile(uri, {
    ignoreIfExists: true,
    ...(contents ? { contents } : {}),
  });
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error(t("Could not create note"));
  }
  if (missing) {
    warnMissingTemplate(missing, isTemplateFromVault());
  }
  return uri.toString();
}

function isThere(uri: vscode.Uri): Thenable<boolean> {
  return vscode.workspace.fs.stat(uri).then(
    () => true,
    () => false,
  );
}

/**
 * The folder links in `sourceUri` are relative to: a note's parent. The
 * Quick Switcher, with no note open, names the vault itself as the source,
 * by a folder URI (`file:///vault/`), which is its own folder; its parent
 * would be above the vault.
 */
function sourceFolderOf(sourceUri: vscode.Uri): vscode.Uri {
  return sourceUri.path.endsWith("/")
    ? sourceUri
    : vscode.Uri.joinPath(sourceUri, "..");
}

/** `relative` inside the vault root or the source note's folder. */
function inFolder(
  folder: LinkFolder,
  relative: string,
  places: { base: vscode.Uri; sourceUri: vscode.Uri },
): vscode.Uri {
  const parent =
    folder === "vault" ? places.base : sourceFolderOf(places.sourceUri);
  return vscode.Uri.joinPath(parent, relative);
}

/** The template of the vault at `base`, its date and time filled in. */
async function readTemplate(
  base: vscode.Uri,
  setting: string,
  logger: Logger,
): Promise<{
  /** What the note is created with; absent, it is created empty. */
  contents?: Uint8Array;
  /** The setting's path, when it names no file that can be read. */
  missing?: string;
}> {
  const names = setting.split(/[\\/]+/).filter(Boolean);
  if (names.length === 0) {
    return {};
  }
  try {
    const uri = await templateFile(base, names);
    if (uri) {
      await contained(base, uri);
      const text = newNoteText(
        await savedOrTypedText(uri),
        new Date(),
        vscode.env.language,
      );
      return { contents: new TextEncoder().encode(text) };
    }
  } catch (error) {
    // A note must still be made when its template cannot be read.
    logger.warn("Could not read the template for new notes", error);
  }
  return { missing: names.join("/") };
}

/** Says why a new note is empty, without holding up its opening. */
function warnMissingTemplate(path: string, fromVault: boolean): void {
  const openSettings = t("Open Settings");
  // The VS Code setting is then empty, so the message says where to look.
  const message = fromVault
    ? t(
        "The new note is empty: no template file was found at “{0}” (named by newFileTemplate in the vault's Obsidian app.json).",
        path,
      )
    : t("The new note is empty: no template file was found at “{0}”.", path);
  void vscode.window
    .showWarningMessage(message, openSettings)
    .then(async (choice) => {
      if (choice === openSettings) {
        await openSettingsEditor(
          vscode.commands.executeCommand,
          contributionId("files.newNoteTemplate"),
        );
      }
    });
}

/**
 * The file at exactly the path `names` spell, else that path with `.md`.
 * Nothing under a name that starts with a dot is indexed, so it is not found,
 * which also keeps `..` from leaving the vault.
 */
async function templateFile(
  base: vscode.Uri,
  names: readonly string[],
): Promise<vscode.Uri | undefined> {
  if (names.some((name) => name.startsWith("."))) {
    return undefined;
  }
  const withExtension = [...names.slice(0, -1), `${names.at(-1)}.md`];
  return (await fileAt(base, names)) ?? (await fileAt(base, withExtension));
}

/**
 * Follows the listings of the folders the path names: a `stat` alone would
 * ignore letter case on macOS and Windows, and would not find a name composed
 * differently from the setting's.
 */
async function fileAt(
  base: vscode.Uri,
  names: readonly string[],
): Promise<vscode.Uri | undefined> {
  const files = createWorkspaceFiles();
  let uri = base;
  for (const name of names) {
    const entries = await files.list(uri.toString());
    const entry = entries?.find(
      (candidate) => comparable(candidate) === comparable(name),
    );
    if (!entry) {
      return undefined;
    }
    uri = vscode.Uri.joinPath(uri, entry);
  }
  const { type } = await vscode.workspace.fs.stat(uri);
  return type & vscode.FileType.File ? uri : undefined;
}

function comparable(name: string): string {
  // Both no-break spaces count as spaces, the narrow one too.
  return name.replace(/[\u00a0\u202f]/g, " ").normalize("NFC");
}

/** The open document's text, else the file's; a byte order mark is dropped. */
async function savedOrTypedText(uri: vscode.Uri): Promise<string> {
  const open = vscode.workspace.textDocuments.find(
    (document) => document.uri.toString() === uri.toString(),
  );
  return (
    open?.getText() ??
    new TextDecoder().decode(await vscode.workspace.fs.readFile(uri))
  );
}
