import {
  extensionOf,
  folderOf,
  isMarkdownPath,
  joinClamped,
  splitLinktext,
  stemOf,
  withoutNoteExtension,
} from "../../shared/vault-path";
import type { BaseNoteEntry } from "./types";

/** `file.name`: a note's without its extension, any other file's with it. */
export function shownName(entry: BaseNoteEntry): string {
  return isMarkdownPath(entry.path) || !entry.extension
    ? entry.basename
    : `${entry.basename}.${entry.extension}`;
}

/**
 * A link to the vault file at `path`. A wikilink reads what follows `#` as a
 * heading and what follows `|` as its text, so such a name is written as an
 * encoded Markdown destination from the vault root.
 */
export function fileDestination(path: string): {
  target: string;
  wiki: boolean;
} {
  if (!/[#|]/.test(path)) {
    return { target: path, wiki: true };
  }
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return { target: `/${encoded}`, wiki: false };
}

/**
 * The files the entries link, or are linked from, that are not entries: a base
 * asks only for the other files it can list (`scope-analysis.ts`), but its
 * links must find the same files either way. Only their paths are known, and
 * they are never rows.
 */
function linkedOnly(entries: readonly BaseNoteEntry[]): BaseNoteEntry[] {
  const sent = new Set(entries.map((entry) => entry.path));
  const paths = new Set<string>();
  for (const { resolved = [], backlinks } of entries) {
    for (const path of [...resolved, ...backlinks]) {
      if (!sent.has(path)) {
        paths.add(path);
      }
    }
  }
  return Array.from(paths, (path) => ({
    path,
    basename: stemOf(path),
    extension: extensionOf(path),
    mtime: 0,
    ctime: 0,
    size: 0,
    tags: [],
    links: [],
    embeds: [],
    backlinks: [],
  }));
}

/**
 * The file a link names among a base's files, as written in the note at
 * `from`, or in the current row's.
 */
export type ResolveLink = (
  linktext: string,
  from?: string,
) => BaseNoteEntry | undefined;

/**
 * Link resolution over a base's files, in the order the vault index uses:
 * the exact path, then paths that end with the link, those under the linking
 * note's folder first and the shortest first.
 */
export function entryResolver(
  entries: readonly BaseNoteEntry[],
): (linktext: string, sourcePath: string) => BaseNoteEntry | undefined {
  const byName = new Map<string, BaseNoteEntry[]>();
  for (const entry of [...entries, ...linkedOnly(entries)]) {
    const name = shownName(entry).toLowerCase();
    const named = byName.get(name);
    if (named) {
      named.push(entry);
    } else {
      byName.set(name, [entry]);
    }
  }
  return (linktext, sourcePath) => {
    const written = splitLinktext(linktext).path.replace(/\\/g, "/");
    const folder = folderOf(sourcePath);
    const path = /^\.\.?\//.test(written)
      ? joinClamped(folder, written)
      : written.replace(/^\/+/, "");
    const wanted = withoutNoteExtension(path).toLowerCase();
    const named = byName.get(wanted.slice(wanted.lastIndexOf("/") + 1)) ?? [];
    const matches = named.filter((entry) =>
      `/${withoutNoteExtension(entry.path).toLowerCase()}`.endsWith(
        `/${wanted}`,
      ),
    );
    const rank = (entry: BaseNoteEntry) => {
      if (withoutNoteExtension(entry.path).toLowerCase() === wanted) {
        return 0;
      }
      return !folder || entry.path.startsWith(`${folder}/`) ? 1 : 2;
    };
    matches.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.path.length - b.path.length ||
        a.path.localeCompare(b.path),
    );
    return matches[0];
  };
}
