import {
  isDirectoryLink,
  linkCandidatePaths,
} from "../../shared/link-location";
import {
  extensionOf,
  folderOf,
  joinClamped,
  joinVaultPath,
  linkLookupKey,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { VaultFile } from "./api";
import type { FileTable } from "./file-table";

export interface ResolveOptions {
  /** `vscodian.markdown.links.folderNote`, for example `_index.md`; empty to disable. */
  folderNote: string;
}

/**
 * Obsidian's `getLinkpathDest` (DESIGN §12.3), for a link's path without its
 * `#subpath`. Returns every candidate in preference order; the first one is
 * the link's destination.
 *
 * A Markdown link is resolved first by the order a click uses
 * (`linkCandidatePaths`): the first place that holds a file is its file, so
 * the index and navigation name the same one. Wikilinks keep Obsidian's order.
 */
export function resolveCandidates(
  files: FileTable,
  link: { written: string; syntax: LinkSyntax },
  sourcePath: string,
  options: ResolveOptions,
): readonly VaultFile[] {
  const { written, syntax } = link;
  if (isDirectoryLink(written)) {
    return [];
  }
  const found = resolveWritten(files, written, sourcePath, options);
  if (syntax !== "markdown") {
    return found;
  }
  const clicked = clickedFile(files, written, sourcePath);
  if (!clicked) {
    return found;
  }
  return [clicked, ...found.filter((file) => file !== clicked)];
}

/** The file a click on a Markdown link opens: the first candidate that exists. */
function clickedFile(
  files: FileTable,
  written: string,
  sourcePath: string,
): VaultFile | undefined {
  for (const candidate of linkCandidatePaths(written, sourcePath)) {
    const file = withExtension(files, candidate);
    if (file) {
      return file;
    }
  }
  return undefined;
}

function resolveWritten(
  files: FileTable,
  written: string,
  sourcePath: string,
  options: ResolveOptions,
): readonly VaultFile[] {
  if (written === "") {
    const source = files.get(sourcePath);
    return source ? [source] : [];
  }
  const path = relativeToVault(written, sourcePath);
  const direct = directMatch(files, path);
  if (direct) {
    return [direct];
  }
  // Rooted (absolute) links: no suffix fuzzy; only the named folder's note.
  if (written.startsWith("/")) {
    const rootedNote = folderNoteMatch(files, written, sourcePath, options);
    return rootedNote ? [rootedNote] : [];
  }
  const suffix = suffixMatches(files, path, sourcePath, false);
  if (suffix.length > 0) {
    return suffix;
  }
  const folderNote = folderNoteMatch(files, written, sourcePath, options);
  if (folderNote) {
    return [folderNote];
  }
  // A dotted note stem is a last resort after every existing match.
  return extensionOf(path) ? suffixMatches(files, path, sourcePath, true) : [];
}

/**
 * A `./` or `../` link as a vault path, as Obsidian takes it: joined to the
 * source note's folder, with any `..` above the vault root dropped. The
 * result then resolves like any other link (`../B/Same` from a note at the
 * root finds `dup/B/Same.md`).
 */
function relativeToVault(path: string, sourcePath: string): string {
  if (!path.startsWith("./") && !path.startsWith("../")) {
    return path;
  }
  return joinClamped(folderOf(sourcePath), path);
}

/** Steps 2 to 5: exact path, unique basename, root path. */
function directMatch(files: FileTable, path: string): VaultFile | undefined {
  if (path.startsWith("/")) {
    const rooted = joinVaultPath(path);
    return rooted === undefined ? undefined : withExtension(files, rooted);
  }
  const exact = withExtension(files, path);
  if (exact) {
    return exact;
  }
  if (path.includes("/")) {
    return undefined;
  }
  const named = files.withKey(linkLookupKey(path));
  return named.length === 1 ? named[0] : undefined;
}

/** A link without an extension names a note: `Note` finds `Note.md`. */
function withExtension(files: FileTable, path: string): VaultFile | undefined {
  if (extensionOf(path)) {
    return (
      files.find(path) ??
      files.find(`${path}.md`) ??
      files.find(`${path}.markdown`)
    );
  }
  return (
    files.find(`${path}.md`) ??
    files.find(`${path}.markdown`) ??
    files.find(path)
  );
}

/**
 * Step 6: files whose path ends with the link path. Candidates under the
 * source note's folder (or a descendant) come first; within each group the
 * shortest path wins, as in Obsidian, so a link from `notes/daily/` to a name
 * in both `notes/` and `y/` opens `y/x.md`, not the nearer folder. Path order
 * breaks ties so the result does not depend on index order. Only files
 * sharing the link's basename can match, so the lookup table bounds the
 * search instead of a scan of the vault.
 */
function suffixMatches(
  files: FileTable,
  path: string,
  sourcePath: string,
  dottedStem: boolean,
): VaultFile[] {
  const wanted = path.replace(/^\/+/, "").toLowerCase();
  const wantedForms = [wanted];
  if (dottedStem || !extensionOf(path)) {
    wantedForms.push(`${wanted}.md`, `${wanted}.markdown`);
  }
  const sourceFolder = folderOf(sourcePath);
  const matched = files
    .withKey(linkLookupKey(path))
    .filter((file) => {
      const candidate = file.path.toLowerCase();
      return wantedForms.some((form) => endsWithSegments(candidate, form));
    })
    .sort(byLengthThenPath);
  const isUnderSource = (file: VaultFile) =>
    isUnderSourceFolder(folderOf(file.path), sourceFolder);
  return [
    ...matched.filter(isUnderSource),
    ...matched.filter((file) => !isUnderSource(file)),
  ];
}

/** Source folder itself, or a descendant; empty sourceFolder is the vault root. */
function isUnderSourceFolder(
  candidateFolder: string,
  sourceFolder: string,
): boolean {
  if (sourceFolder === "") {
    // Every vault path is under the root; treat all as under-source.
    return true;
  }
  return (
    candidateFolder === sourceFolder ||
    candidateFolder.startsWith(`${sourceFolder}/`)
  );
}

function endsWithSegments(path: string, suffix: string): boolean {
  return path === suffix || path.endsWith(`/${suffix}`);
}

function byLengthThenPath(a: VaultFile, b: VaultFile): number {
  return a.path.length - b.path.length || compare(a.path, b.path);
}

function compare(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

/**
 * A link to a folder names its folder note, looked for in the places a click
 * tries (`linkCandidatePaths`), so a click and the index agree on `/`,
 * `/projects/reading/` and a bare `sub/` beside the note. The file table
 * ignores case, as the click's folder-note lookup does.
 */
function folderNoteMatch(
  files: FileTable,
  written: string,
  sourcePath: string,
  options: ResolveOptions,
): VaultFile | undefined {
  if (!options.folderNote) {
    return undefined;
  }
  for (const folder of linkCandidatePaths(written, sourcePath)) {
    const note = files.find(
      folder ? `${folder}/${options.folderNote}` : options.folderNote,
    );
    if (note) {
      return note;
    }
  }
  return undefined;
}
