import { metadata } from "../../markdown/metadata";
import type { LinkMetadata } from "../../markdown/metadata";
import {
  linkpathOf,
  linkSyntax,
  vaultLinks,
} from "../../markdown/metadata/linkpaths";
import type { FileTextEdits } from "../../shared/host";
import { formatLinkSource, linkSource } from "./link-source";
import { withRenamedLabel } from "./rename-label";
import { fitsWikilink, wikilinkAsMarkdown } from "./wikilink-fallback";
import { linkRewriteEdits, pointLocator } from "./yaml-safe-edits";
import {
  folderOf,
  isMarkdownPath,
  lookupKey,
  nameOf,
  relativeLinkPath,
  withoutNoteExtension,
  type LinkSyntax,
} from "../../shared/vault-path";

export type LinkFormat = "shortest" | "relative" | "absolute";

export interface RewriteContext {
  /** Old vault path → new vault path, for every file being renamed. */
  renames: ReadonlyMap<string, string>;
  /** Resolve a link path from a note, before the rename. */
  resolve(
    linkpath: string,
    sourcePath: string,
    syntax: LinkSyntax,
  ): string | undefined;
  /**
   * Resolve a link path from a note's new path, in the vault as it is after
   * the rename: the file the link would name if its text were left as it is.
   */
  resolveAfter(
    linkpath: string,
    sourcePath: string,
    syntax: LinkSyntax,
  ): string | undefined;
  /** Every vault path after the rename, to tell whether a name is unique. */
  pathsAfter: readonly string[];
  format: LinkFormat;
}

type Edit = FileTextEdits["edits"][number];

/** A link a rename changes, and the vault path it points at afterwards. */
export interface LinkChange {
  link: LinkMetadata;
  newTarget: string;
  /**
   * The link's written path when its target was renamed; `undefined` when
   * only the source note moved, so its own links keep their text.
   */
  oldPath: string | undefined;
}

/**
 * The links of a note that renaming files changes: those to a renamed file,
 * and, when the note itself moves to another folder, those that would name
 * another file (or none) from its new path with their text as it is.
 * Even a bare name can change its target when a nearer file shadows it.
 * Testing the original spelling needs only link resolution,
 * so the index's parsed links answer it as well as a note's text does.
 */
export function changedLinks(
  links: readonly LinkMetadata[],
  sourcePath: string,
  context: Pick<RewriteContext, "renames" | "resolve" | "resolveAfter">,
): LinkChange[] {
  const newSource = context.renames.get(sourcePath) ?? sourcePath;
  const sourceMoved =
    newSource !== sourcePath && folderOf(newSource) !== folderOf(sourcePath);
  const changes: LinkChange[] = [];
  for (const link of links) {
    const linkpath = linkpathOf(link)!;
    const syntax = linkSyntax(link);
    const target = context.resolve(linkpath, sourcePath, syntax);
    if (!target) {
      continue;
    }
    const newTarget = context.renames.get(target) ?? target;
    if (
      newTarget !== target ||
      (sourceMoved &&
        context.resolveAfter(linkpath, newSource, syntax) !== newTarget)
    ) {
      changes.push({
        link,
        newTarget,
        oldPath: newTarget === target ? undefined : linkpath,
      });
    }
  }
  return changes;
}

/**
 * Whether renaming files changes the text of any of a note's links, from its
 * parsed links alone. A link to a moved file can keep its text (a link by
 * name to a note moved to another folder), and then is no change.
 */
export function changesLinkText(
  links: readonly LinkMetadata[],
  sourcePath: string,
  context: RewriteContext,
): boolean {
  const newSource = context.renames.get(sourcePath) ?? sourcePath;
  return changedLinks(links, sourcePath, context).some((change) => {
    const { original } = change.link;
    return rewriterOf(change, newSource, context)(original) !== original;
  });
}

/**
 * Edits that keep a note's links pointing at renamed files, as Obsidian's
 * **Automatically update internal links**. Each link keeps its form
 * (wikilink or Markdown link), its `#subpath` and its alias; the path is
 * written in the new-link format, usually without a leading `/`,
 * as Obsidian writes it. A moved note's own links are also rewritten when
 * their text would name another file from its new folder. A link whose text
 * stays the same gets no edit, so a note with none is not touched.
 */
export function rewriteLinks(
  text: string,
  sourcePath: string,
  context: RewriteContext,
): Edit[] {
  const newSource = context.renames.get(sourcePath) ?? sourcePath;
  const changes = changedLinks(vaultLinks(metadata(text)), sourcePath, context);
  const rewrites = changes.map((change) => ({
    from: change.link.position.start.offset,
    to: change.link.position.end.offset,
    rewrite: rewriterOf(change, newSource, context),
  }));
  const pointAt = pointLocator(text);
  return linkRewriteEdits(text, rewrites)
    .filter((edit) => edit.insert !== text.slice(edit.from, edit.to))
    .map((edit) => ({
      start: pointAt(edit.from),
      end: pointAt(edit.to),
      text: edit.insert,
    }));
}

/** The link's new source text from its current one. */
function rewriterOf(
  change: LinkChange,
  newSource: string,
  context: RewriteContext,
): (original: string) => string {
  return (original) => rewritten(original, change, newSource, context);
}

/** The configured spelling, including the target's original extension. */
function targetPath(
  target: string,
  source: string,
  context: RewriteContext,
): string {
  if (context.format === "relative") {
    const paths = lowerCasePaths(context.pathsAfter);
    return relativeLinkPath(folderOf(source), target, (path) =>
      paths.has(path.toLowerCase()),
    );
  }
  if (
    context.format === "shortest" &&
    lookupKeyCounts(context.pathsAfter).get(lookupKey(target)) === 1
  ) {
    return nameOf(target);
  }
  return target;
}

/** A shorter spelling can select a namesake, even when the target is at the root. */
function verifiedPath(
  preferred: string,
  syntax: LinkSyntax,
  target: string,
  {
    source,
    resolveAfter,
  }: { source: string; resolveAfter: RewriteContext["resolveAfter"] },
): string {
  const reachesTarget = (path: string) =>
    resolveAfter(path, source, syntax) === target;
  if (reachesTarget(preferred)) {
    return preferred;
  }
  if (
    syntax === "wikilink" &&
    isMarkdownPath(target) &&
    reachesTarget(withoutNoteExtension(target))
  ) {
    return withoutNoteExtension(target);
  }
  return reachesTarget(target) ? target : `/${target}`;
}

const keyCounts = new WeakMap<readonly string[], Map<string, number>>();

/**
 * How many of `paths` share each lookup key, counted once per rename rather
 * than once per link: a hub note's backlinks would otherwise scan the whole
 * vault for each link, inside VS Code's rename timeout.
 */
function lookupKeyCounts(paths: readonly string[]): Map<string, number> {
  let counts = keyCounts.get(paths);
  if (!counts) {
    counts = new Map();
    for (const path of paths) {
      const key = lookupKey(path);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    keyCounts.set(paths, counts);
  }
  return counts;
}

const lowerCaseSets = new WeakMap<readonly string[], Set<string>>();

/** `paths` lower-cased, built once per rename rather than once per link. */
function lowerCasePaths(paths: readonly string[]): Set<string> {
  let set = lowerCaseSets.get(paths);
  if (!set) {
    set = new Set(paths.map((path) => path.toLowerCase()));
    lowerCaseSets.set(paths, set);
  }
  return set;
}

/**
 * The link's source text with its path replaced, and with an alias or text
 * that showed the renamed file's name (`oldPath`) following it.
 */
function rewritten(
  original: string,
  { newTarget: target, oldPath }: LinkChange,
  newSource: string,
  context: RewriteContext,
): string {
  const source = linkSource(original);
  if (!source) {
    return original;
  }
  const isWikilink = source.opening.endsWith("[[");
  const path = targetPath(target, newSource, context);
  const preferred =
    isWikilink && isMarkdownPath(target) ? withoutNoteExtension(path) : path;
  const resolution = { source: newSource, resolveAfter: context.resolveAfter };
  // Names containing wiki delimiters must be checked as Markdown destinations.
  if (isWikilink && !fitsWikilink(preferred)) {
    const labelled =
      oldPath === undefined
        ? source
        : withRenamedLabel(source, oldPath, preferred);
    const destination = context.format === "relative" ? path : target;
    return wikilinkAsMarkdown(
      labelled,
      verifiedPath(destination, "markdown", target, resolution),
      preferred,
    );
  }
  const newPath = verifiedPath(
    preferred,
    isWikilink ? "wikilink" : "markdown",
    target,
    resolution,
  );
  const labelled =
    oldPath === undefined ? source : withRenamedLabel(source, oldPath, newPath);
  return formatLinkSource(labelled, newPath, source.subpath);
}
