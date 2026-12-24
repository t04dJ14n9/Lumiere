import type { NoteMetadata } from "../../markdown/metadata";
import {
  linkpathOf,
  linkSyntax,
  vaultLinks,
} from "../../markdown/metadata/linkpaths";
import {
  linkLookupKey,
  withoutNoteExtension,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { Backlink, VaultFile } from "./api";

export interface IndexedLink {
  path: string;
  syntax: LinkSyntax;
}

type Resolver = (
  linkpath: string,
  sourcePath: string,
  syntax: LinkSyntax,
) => VaultFile | undefined;

/**
 * The vault paths a note links to, as written: links, embeds and links in
 * properties, without `#subpaths`, each with the syntax that produced it.
 */
export function outgoingLinks(metadata: NoteMetadata): IndexedLink[] {
  return vaultLinks(metadata).map((link) => ({
    path: linkpathOf(link)!,
    syntax: linkSyntax(link),
  }));
}

/**
 * Obsidian's `resolvedLinks` and `unresolvedLinks`, kept current
 * incrementally. A file event re-resolves only the notes whose links mention
 * that file's name (Obsidian's `updateRelatedLinks`).
 */
export class LinkMaps {
  private readonly linkpaths = new Map<string, readonly IndexedLink[]>();
  private readonly resolved = new Map<string, Map<string, number>>();
  private readonly unresolved = new Map<string, Map<string, number>>();
  /** Lower-case link name → notes whose links use that name. */
  private readonly mentions = new Map<string, Set<string>>();
  /** Target path → the notes that link to it and how often: `resolved` inverted. */
  private readonly incoming = new Map<string, Map<string, number>>();

  /** @param onChanged Called when a note's resolved or unresolved links come out different. */
  constructor(
    private readonly resolve: Resolver,
    private readonly onChanged: () => void = () => {},
  ) {}

  sources(): IterableIterator<string> {
    return this.linkpaths.keys();
  }

  setLinks(sourcePath: string, links: readonly IndexedLink[]): void {
    this.forgetMentions(sourcePath);
    this.linkpaths.set(sourcePath, links);
    for (const link of links) {
      const key = mentionKey(link.path);
      const sources = this.mentions.get(key) ?? new Set<string>();
      sources.add(sourcePath);
      this.mentions.set(key, sources);
    }
    this.resolveSource(sourcePath);
  }

  deleteSource(sourcePath: string): void {
    this.forgetMentions(sourcePath);
    this.linkpaths.delete(sourcePath);
    const before = this.resolved.get(sourcePath);
    const unresolvedBefore = this.unresolved.get(sourcePath);
    this.resolved.delete(sourcePath);
    this.unresolved.delete(sourcePath);
    this.reindex(sourcePath, before, undefined);
    if (before?.size || unresolvedBefore?.size) {
      this.onChanged();
    }
  }

  /** Notes whose links mention any of these lookup keys. */
  sourcesMentioning(keys: Iterable<string>): Set<string> {
    const sources = new Set<string>();
    for (const key of keys) {
      for (const source of this.mentions.get(key) ?? []) {
        sources.add(source);
      }
    }
    return sources;
  }

  resolveSources(sourcePaths: Iterable<string>): void {
    for (const sourcePath of sourcePaths) {
      this.resolveSource(sourcePath);
    }
  }

  resolvedLinks(sourcePath: string): ReadonlyMap<string, number> {
    return this.resolved.get(sourcePath) ?? new Map();
  }

  unresolvedLinks(sourcePath: string): ReadonlyMap<string, number> {
    return this.unresolved.get(sourcePath) ?? new Map();
  }

  /** `resolvedLinks` inverted, as Obsidian does; kept as links resolve, so a call costs the target's own backlinks, not the vault. */
  backlinks(targetPath: string): Backlink[] {
    const backlinks: Backlink[] = [];
    for (const [path, count] of this.incoming.get(targetPath) ?? []) {
      if (count && path !== targetPath) {
        backlinks.push({ path, count });
      }
    }
    return backlinks.sort((a, b) => (a.path < b.path ? -1 : 1));
  }

  private resolveSource(sourcePath: string): void {
    const resolved = new Map<string, number>();
    const unresolved = new Map<string, number>();
    for (const link of this.linkpaths.get(sourcePath) ?? []) {
      const target = this.resolve(link.path, sourcePath, link.syntax);
      const counts = target ? resolved : unresolved;
      const key = target ? target.path : withoutNoteExtension(link.path);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const resolvedBefore = this.resolved.get(sourcePath);
    const unresolvedBefore = this.unresolved.get(sourcePath);
    this.resolved.set(sourcePath, resolved);
    this.unresolved.set(sourcePath, unresolved);
    this.reindex(sourcePath, resolvedBefore, resolved);
    if (
      !sameCounts(resolvedBefore, resolved) ||
      !sameCounts(unresolvedBefore, unresolved)
    ) {
      this.onChanged();
    }
  }

  /** Move a note's entries in `incoming` from its old resolved links to its new ones. */
  private reindex(
    sourcePath: string,
    before: ReadonlyMap<string, number> | undefined,
    after: ReadonlyMap<string, number> | undefined,
  ): void {
    for (const target of before?.keys() ?? []) {
      const sources = this.incoming.get(target);
      sources?.delete(sourcePath);
      if (sources?.size === 0) {
        this.incoming.delete(target);
      }
    }
    for (const [target, count] of after ?? []) {
      const sources = this.incoming.get(target) ?? new Map<string, number>();
      sources.set(sourcePath, count);
      this.incoming.set(target, sources);
    }
  }

  private forgetMentions(sourcePath: string): void {
    for (const link of this.linkpaths.get(sourcePath) ?? []) {
      const key = mentionKey(link.path);
      const sources = this.mentions.get(key);
      sources?.delete(sourcePath);
      if (sources?.size === 0) {
        this.mentions.delete(key);
      }
    }
  }
}

/** A folder link may end in `/`, which leaves no name to look the link up by. */
function mentionKey(linkpath: string): string {
  return linkLookupKey(linkpath.replace(/\/+$/u, ""));
}

/** Same entries in the same order; a missing map is an empty one, as the readers see it. */
function sameCounts(
  a: ReadonlyMap<string, number> | undefined,
  b: ReadonlyMap<string, number> | undefined,
): boolean {
  if ((a?.size ?? 0) !== (b?.size ?? 0)) {
    return false;
  }
  if (!a || !b) {
    return true;
  }
  const other = b.entries();
  for (const [key, count] of a) {
    const next = other.next().value!;
    if (next[0] !== key || next[1] !== count) {
      return false;
    }
  }
  return true;
}
