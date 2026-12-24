import type { VaultFile, VaultIndex } from "../vault/api";
import {
  anyScope,
  inFileScope,
  type FileScope,
} from "../../markdown/bases/file-scope";
import { isMarkdownPath } from "../../shared/vault-path";
import type { BaseNoteEntry } from "./api";
import {
  encodeFiles,
  fileEntry,
  type BaseFileColumns,
} from "./base-file-columns";
import {
  noteLinks,
  noteTags,
  propertyMarkdownPaths,
  sanitizeFrontmatter,
} from "./base-note";
import type { VaultCanvases } from "./canvas-links";
import { VersionedEntries } from "./versioned-entries";

/** What a base embed receives of its panel's snapshot of the vault's notes. */
export interface BaseSnapshotReply {
  /** The snapshot's version, which the page sends back as the one it holds. */
  snapshot: number;
  /** Every entry, when the page holds no usable copy. */
  entries?: BaseNoteEntry[];
  /** The entries that changed since the version the page holds. */
  changed?: BaseNoteEntry[];
  thisEntry?: BaseNoteEntry;
}

/** As `BaseSnapshotReply`, for the files that are not notes. */
export interface BaseFilesReply {
  snapshot: number;
  files?: BaseFileColumns;
  changed?: BaseFileColumns;
}

/**
 * One snapshot of the vault's files for all of a panel's bases: the notes,
 * and apart from them the other files its bases have asked for. Each is built
 * again only after the vault changed (`invalidate`), and a page that holds a
 * copy is sent nothing, or only the entries that changed since the version
 * before, rather than the whole vault for every embed.
 */
export class BaseSnapshots {
  private readonly notes = new VersionedEntries(() => this.build());
  private readonly others = new VersionedEntries(() => this.buildOthers());
  /** The scopes of other files asked for, by their JSON. */
  private readonly asked = new Map<string, FileScope>();
  private linkedFrom?: ReturnType<typeof linkGraph>;
  constructor(
    private readonly vault: VaultIndex,
    /** As last read: the caller reads them again before asking for a reply. */
    private readonly canvases: Pick<VaultCanvases, "get"> = new Map(),
  ) {}

  /** The vault changed: the next reply builds the snapshot again. */
  invalidate(): void {
    delete this.linkedFrom;
    this.notes.invalidate();
    this.others.invalidate();
  }

  /**
   * The reply for a base embedded in the note at `source` (a vault path),
   * for a page that holds version `have` of the snapshot.
   */
  reply(
    source: string | undefined,
    have: number | undefined,
  ): BaseSnapshotReply {
    const reply = this.notes.reply(have);
    const thisEntry = source ? this.notes.entry(source) : undefined;
    return { ...reply, ...(thisEntry && { thisEntry }) };
  }

  /**
   * The files in `scope` that are not notes, among all those asked for, for a
   * page that holds version `have` of that list.
   */
  files(scope: FileScope, have: number | undefined): BaseFilesReply {
    const key = JSON.stringify(scope);
    if (!this.asked.has(key)) {
      this.asked.set(key, scope);
      this.others.invalidate();
    }
    const { snapshot, entries, changed } = this.others.reply(have);
    return {
      snapshot,
      ...(entries && { files: encodeFiles(entries) }),
      ...(changed && { changed: encodeFiles(changed) }),
    };
  }

  private build(): BaseNoteEntry[] {
    const { resolved, backlinks } = this.graph();
    return this.wanted((path) => isMarkdownPath(path)).map((file) =>
      buildNoteEntry(this.vault, file, {
        resolved: resolved.get(file.path) ?? [],
        backlinks: backlinks.get(file.path) ?? [],
      }),
    );
  }

  private buildOthers(): BaseNoteEntry[] {
    const scope = anyScope([...this.asked.values()]);
    const { resolved, backlinks } = this.graph();
    return this.wanted(
      (path) => !isMarkdownPath(path) && inFileScope(scope, path),
    ).map(({ path, size, mtime, ctime, excluded }) => {
      const canvas = this.canvases.get(path);
      const stats = { size, mtime, ctime };
      return {
        ...fileEntry(path, { ...stats, backlinks: backlinks.get(path) ?? [] }),
        ...(canvas && { ...canvas, resolved: resolved.get(path) ?? [] }),
        ...(excluded && { excluded }),
      };
    });
  }

  /** Excluded files too: they are no rows, but links find them. */
  private wanted(isWanted: (path: string) => boolean): VaultFile[] {
    if (typeof this.vault.files !== "function") {
      return [];
    }
    return this.vault.files().filter((file) => isWanted(file.path));
  }

  private graph(): ReturnType<typeof linkGraph> {
    this.linkedFrom ??= linkGraph(this.vault, this.canvases);
    return this.linkedFrom;
  }
}

/**
 * The paths every file's links resolve to, its properties' among them, and
 * every file's backlinks from one pass over them. The index computes one note's backlinks by inverting
 * every note's links, so asking it for each note costs n² for n notes.
 */
function linkGraph(
  vault: VaultIndex,
  canvases: Pick<VaultCanvases, "get">,
): {
  resolved: Map<string, string[]>;
  backlinks: Map<string, string[]>;
} {
  const resolved = new Map<string, string[]>();
  const backlinks = new Map<string, string[]>();
  if (typeof vault.resolvedLinks !== "function") {
    return { resolved, backlinks };
  }
  for (const { path } of vault.files()) {
    const canvas = canvases.get(path);
    const targets = canvas
      ? filesNamed(vault, path, canvas.links)
      : noteTargets(vault, path);
    resolved.set(path, targets);
    for (const target of targets) {
      const sources = backlinks.get(target);
      if (sources) {
        sources.push(path);
      } else {
        backlinks.set(target, [path]);
      }
    }
  }
  for (const sources of backlinks.values()) {
    sources.sort();
  }
  return { resolved, backlinks };
}

/** The paths of the files the note's links and properties resolve to. */
function noteTargets(vault: VaultIndex, path: string): string[] {
  const targets = new Set(vault.resolvedLinks(path).keys());
  const properties = sanitizeFrontmatter(vault.metadata?.(path)?.frontmatter);
  for (const linkpath of propertyMarkdownPaths(properties)) {
    const file = vault.resolveLink(linkpath, path, "markdown");
    if (file) {
      targets.add(file.path);
    }
  }
  return [...targets];
}

/** The paths of the files `links`, written in the file at `source`, name. */
function filesNamed(
  vault: VaultIndex,
  source: string,
  links: readonly string[],
): string[] {
  const paths = links.flatMap((link) => {
    // A file card's path holds any `#` of its file's name.
    const file = vault.file(link) ?? vault.resolveLink(link, source);
    return file ? [file.path] : [];
  });
  return [...new Set(paths)];
}

function buildNoteEntry(
  vault: VaultIndex,
  file: VaultFile,
  { resolved, backlinks }: { resolved: string[]; backlinks: string[] },
): BaseNoteEntry {
  const meta =
    typeof vault.metadata === "function"
      ? vault.metadata(file.path)
      : undefined;
  const frontmatter = sanitizeFrontmatter(meta?.frontmatter);
  return {
    path: file.path,
    basename: file.basename,
    extension: file.extension,
    mtime: file.mtime,
    ctime: file.ctime,
    size: file.size,
    ...(file.excluded && { excluded: true }),
    ...(frontmatter ? { frontmatter } : {}),
    ...(meta
      ? { tags: noteTags(meta, frontmatter), ...noteLinks(meta, frontmatter) }
      : { tags: [], links: [], embeds: [] }),
    resolved,
    backlinks,
  };
}
