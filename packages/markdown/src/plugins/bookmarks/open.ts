import { subpathFragment } from "../../markdown/bookmarks/model";
import {
  externalScheme,
  isUnsafeScheme,
  openExternal,
} from "../../shared/external-link";
import type {
  Dialogs,
  HostCommands,
  HostWorkspace,
  Navigation,
  OpenPlace,
} from "../../shared/host";
import { joinContained } from "../../shared/workspace-path";
import type { BookmarkTarget } from "./tree";
import { t } from "@workshop/l10n";

export interface OpenServices {
  navigation: Navigation;
  workspace: HostWorkspace;
  hostCommands: HostCommands;
  dialogs: Dialogs;
}

/** Opened, its file or folder is gone, or nothing was opened on purpose. */
export type OpenResult = "opened" | "missing" | "declined";

/**
 * Open what a bookmark saved, as Obsidian does on a click: a note or file
 * (at its heading or block), a folder shown in the Explorer, a link. Every
 * path is checked to be inside the bookmark's own vault, whichever note is
 * open. Saved searches and graph views cannot open yet: they say so.
 */
export async function openBookmark(
  services: OpenServices,
  target: BookmarkTarget,
  place: OpenPlace = "here",
): Promise<OpenResult> {
  switch (target.kind) {
    case "file":
    case "heading":
    case "block":
      return openFile(services, target, place);
    case "folder":
      return revealFolder(services, target);
    case "url":
      return openUrl(services, target.url ?? "");
    default:
      services.dialogs.inform(unsupported(target));
      return "declined";
  }
}

async function openFile(
  services: OpenServices,
  target: BookmarkTarget,
  place: OpenPlace,
): Promise<OpenResult> {
  const uri = await vaultTarget(services.workspace, target);
  if (!(await exists(services.workspace, uri))) {
    return "missing";
  }
  // The editor finds the heading or block in the note's current text, as a
  // link does, so a cold vault index or unsaved edits cannot misplace it.
  await services.navigation.open(
    target.root,
    uri,
    subpathFragment(target.subpath),
    place,
  );
  return "opened";
}

async function revealFolder(
  services: OpenServices,
  target: BookmarkTarget,
): Promise<OpenResult> {
  const uri = await vaultTarget(services.workspace, target);
  if (!(await exists(services.workspace, uri))) {
    return "missing";
  }
  await services.hostCommands.execute("revealInExplorer", uri);
  return "opened";
}

async function openUrl(
  services: OpenServices,
  url: string,
): Promise<OpenResult> {
  const scheme = externalScheme(url);
  if (!scheme) {
    services.dialogs.error(t("This bookmark's link is not a URL: {0}", url));
    return "declined";
  }
  if (isUnsafeScheme(scheme)) {
    services.dialogs.error(
      t("Lumiere does not open {0} links from bookmarks: {1}", scheme, url),
    );
    return "declined";
  }
  return (await openExternal(services.navigation, scheme, url))
    ? "opened"
    : "declined";
}

/** The bookmark's path in its vault, refused when it leads out of the vault. */
async function vaultTarget(
  workspace: HostWorkspace,
  target: BookmarkTarget,
): Promise<string> {
  const uri = joinContained(target.root, target.path ?? "");
  const authorize = workspace.files.authorize;
  if (!uri || !authorize) {
    throw new Error(t("This bookmark points outside its vault."));
  }
  await authorize(target.root, uri);
  return uri;
}

async function exists(workspace: HostWorkspace, uri: string): Promise<boolean> {
  try {
    await workspace.stat(uri);
    return true;
  } catch (error) {
    if (isMissing(error)) {
      return false;
    }
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error)) {
    return false;
  }
  return error.code === "FileNotFound" || error.code === "ENOENT";
}

function unsupported(target: BookmarkTarget): string {
  switch (target.kind) {
    case "search":
      return t(
        "Lumiere cannot open saved searches yet. This bookmark searches for: {0}",
        target.query ?? "",
      );
    case "graph":
      return t("Lumiere cannot open saved graph views yet.");
    default:
      return t(
        "Lumiere cannot open this kind of bookmark ({0}).",
        target.type || t("no type"),
      );
  }
}
