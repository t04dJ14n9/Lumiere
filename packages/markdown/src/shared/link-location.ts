/**
 * Where a host's file system looks for the file a link path names, and where
 * it makes a note for a link that names none. A click and a preview share
 * this so a link reaches the same file from either; it is pure so that they
 * cannot drift apart.
 */

import {
  folderOf,
  isMarkdownPath,
  joinClamped,
  joinVaultPath,
} from "./vault-path";

/** A folder a link path can be joined onto. */
export type LinkFolder = "vault" | "source";

export interface LinkLocation {
  /** The path to join onto each folder in turn, without a leading `/`. */
  relative: string;
  /** Folders to try in this order; the first one that holds the file wins. */
  folders: readonly [LinkFolder, ...LinkFolder[]];
}

/** `./`, `../`, `.` and `..` start from the source note's folder. */
const EXPLICITLY_RELATIVE = /^\.\.?(?:\/|$)/;

/** A link that names a folder (`.`, `..`, `./`, `../`): the index resolves it to no note, even if a note shares the folder's name. */
export function isDirectoryLink(path: string): boolean {
  return /^\.\.?\/?$/.test(path);
}

/**
 * Where the file a link names is looked for, and nothing else: whether a
 * missing file may be made does not change which existing file a link names
 * (see `creationLocation`). Mirrors Obsidian's `getLinkpathDest`: `./` and
 * `../` start from the source note's folder, a leading `/` from the vault
 * root, and any other path with folders is tried from the vault root first
 * (so `[[wiki/area/Note]]` finds the same file from every note) and then
 * from the source folder (so the Markdown link `sub/Note.md` finds a sibling
 * folder's file). A bare file name is the source note's neighbour, and then
 * the vault root's file of that name, so a link to a note at the root still
 * opens it from a note in a folder.
 */
export function linkLocation(link: string): LinkLocation {
  if (link.startsWith("/")) {
    return { relative: link.slice(1), folders: ["vault"] };
  }
  if (EXPLICITLY_RELATIVE.test(link)) {
    return { relative: link, folders: ["source"] };
  }
  return {
    relative: link,
    folders: link.includes("/") ? ["vault", "source"] : ["source", "vault"],
  };
}

/**
 * The vault paths a link may name, in the order a click tries them: each folder
 * `linkLocation` gives, joined to the link (`source` to the note's own folder).
 * A link that starts with `./` or `../` drops a `..` above the vault root, as
 * Obsidian and the index do, so `../x.md` in a root note names the root's
 * `x.md`. Any other join that would leave the vault stays in its place as
 * `undefined`: a click refuses the link there, while the index has no such
 * file to look for (`linkCandidatePaths`).
 * A path two folders share is listed once; an empty link names no path.
 */
export function linkPlaces(
  link: string,
  sourcePath: string,
  fallbackPath?: string,
): (string | undefined)[] {
  if (!link) {
    return [];
  }
  const { relative, folders } = linkLocation(link);
  const sourceFolder = folderOf(sourcePath);
  const clamped = link.startsWith("./") || link.startsWith("../");
  const places = folders.map((folder) => {
    const from = folder === "vault" ? "" : sourceFolder;
    // A source folder that is itself above the vault names nothing.
    return clamped && joinVaultPath(from) !== undefined
      ? joinClamped(from, relative)
      : joinVaultPath(from, relative);
  });
  // A fallback must never precede a refused join or bypass containment.
  if (fallbackPath) {
    places.push(joinVaultPath(fallbackPath));
  }
  return places.filter((place, at) => places.indexOf(place) === at);
}

/**
 * The vault paths a link may name, in the order a click tries them, without
 * the places outside the vault. The index uses this same order, so a click, a
 * backlink, a rename and a deletion name the same file.
 */
export function linkCandidatePaths(link: string, sourcePath: string): string[] {
  return linkPlaces(link, sourcePath).filter(
    (place): place is string => place !== undefined,
  );
}

/**
 * Where a note is made for a link that names no existing file. Creating
 * never falls back to another folder, and a foldered path that is neither
 * explicitly relative nor rooted is made at the vault root. A bare file name
 * is made at the vault root here and then follows `newNoteFolder` (see
 * `followsNewNoteFolder`).
 */
export function creationLocation(link: string): {
  relative: string;
  folder: LinkFolder;
} {
  if (link.startsWith("/")) {
    return { relative: link.slice(1), folder: "vault" };
  }
  return {
    relative: link,
    folder: EXPLICITLY_RELATIVE.test(link) ? "source" : "vault",
  };
}

/**
 * What to ask navigation for when the index has no file for `link` and a click
 * is to make one: the note, base or canvas itself, so that a folder of the
 * link's name is not taken for it. A link that only names a folder (`./`, `/`)
 * stays as it is.
 */
export function missingNoteFile(link: string): string {
  const name = link.replace(/\/+$/u, "");
  if (!name || isDirectoryLink(name) || isMarkdownPath(name)) {
    return link;
  }
  return /\.(?:base|canvas)$/iu.test(name) ? name : `${name}.md`;
}

/**
 * Whether a created note goes to `newNoteFolder`: only a bare file name does.
 * A path with folders is made where it says, never nested under the setting.
 */
export function followsNewNoteFolder(link: string): boolean {
  return !link.includes("/");
}
