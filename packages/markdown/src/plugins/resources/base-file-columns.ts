/**
 * The files of a base that are not notes, as they cross to the page: columns,
 * since a vault can hold tens of thousands and almost all they have of their
 * own is a path, a size, two times and the files linking to them.
 */
import { extensionOf, stemOf } from "../../shared/vault-path";
import type { BaseNoteEntry } from "./api";

export interface BaseFileColumns {
  paths: string[];
  sizes: number[];
  mtimes: number[];
  ctimes: number[];
  /** The files linking to each file that has any, by its path. */
  backlinks: Record<string, string[]>;
  /** The links of each file that has any (a canvas), by its path. */
  links: Record<
    string,
    Pick<BaseNoteEntry, "links" | "linkLabels"> & { resolved: string[] }
  >;
  /** The paths of the excluded ones. */
  excluded: string[];
}

export function encodeFiles(
  entries: readonly BaseNoteEntry[],
): BaseFileColumns {
  return {
    paths: entries.map((entry) => entry.path),
    sizes: entries.map((entry) => entry.size),
    mtimes: entries.map((entry) => entry.mtime),
    ctimes: entries.map((entry) => entry.ctime),
    backlinks: Object.fromEntries(
      entries.flatMap((entry) =>
        entry.backlinks.length > 0 ? [[entry.path, entry.backlinks]] : [],
      ),
    ),
    links: Object.fromEntries(
      entries.flatMap(({ path, links, linkLabels, resolved }) =>
        links.length > 0
          ? [
              [
                path,
                {
                  links,
                  resolved: resolved ?? [],
                  ...(linkLabels && { linkLabels }),
                },
              ],
            ]
          : [],
      ),
    ),
    excluded: entries.flatMap((entry) => (entry.excluded ? [entry.path] : [])),
  };
}

/** An entry for a file that is not a note: no properties, tags or links. */
export function fileEntry(
  path: string,
  stats: Pick<BaseNoteEntry, "size" | "mtime" | "ctime" | "backlinks">,
): BaseNoteEntry {
  return {
    path,
    basename: stemOf(path),
    extension: extensionOf(path),
    ...stats,
    tags: [],
    links: [],
    resolved: [],
    embeds: [],
  };
}

/** The entries a reply carries: all the files, or those that changed. */
export function decodeFiles(reply: {
  files?: BaseFileColumns;
  changed?: BaseFileColumns;
  snapshot: number;
}) {
  const { snapshot, files, changed } = reply;
  return {
    snapshot,
    ...(files && { entries: decodeColumns(files) }),
    ...(changed && { changed: decodeColumns(changed) }),
  };
}

function decodeColumns(columns: BaseFileColumns): BaseNoteEntry[] {
  const excluded = new Set(columns.excluded);
  return columns.paths.map((path, at) => ({
    ...fileEntry(path, {
      size: columns.sizes[at]!,
      mtime: columns.mtimes[at]!,
      ctime: columns.ctimes[at]!,
      backlinks: Object.hasOwn(columns.backlinks, path)
        ? columns.backlinks[path]!
        : [],
    }),
    ...(Object.hasOwn(columns.links, path) && columns.links[path]),
    ...(excluded.has(path) && { excluded: true }),
  }));
}
