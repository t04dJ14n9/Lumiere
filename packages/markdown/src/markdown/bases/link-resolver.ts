import {
  folderOf,
  joinClamped,
  splitLinktext,
  withoutNoteExtension,
} from "../../shared/vault-path";
import type { BaseNoteEntry } from "./types";

/** The note a link in the current row's note names, among a base's notes. */
export type ResolveLink = (linktext: string) => BaseNoteEntry | undefined;

/**
 * Link resolution over a base's entries, in the order the vault index uses:
 * the exact path, then paths that end with the link, those under the linking
 * note's folder first and the shortest first.
 */
export function entryResolver(
  entries: readonly BaseNoteEntry[],
): (linktext: string, sourcePath: string) => BaseNoteEntry | undefined {
  const byName = new Map<string, BaseNoteEntry[]>();
  for (const entry of entries) {
    const name = entry.basename.toLowerCase();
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
