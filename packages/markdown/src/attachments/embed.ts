import { encodeLinkPath } from "@workshop/agents/link-destination";
import {
  escapeLabel,
  markdownLinkPath,
  type LinkFormat,
} from "../shared/link-path";
import { mediaKind } from "../shared/media-kinds";
import {
  extensionOf,
  folderOf,
  nameOf,
  relativeLinkPath,
  withoutNoteExtension,
} from "../shared/vault-path";

export interface EmbedLink {
  /** The attachment's vault path. */
  readonly path: string;
  /** The note's vault path. */
  readonly notePath: string;
  /** Obsidian's Use [[Wikilinks]]. */
  readonly useWikilinks: boolean;
  /** Obsidian's New link format. */
  readonly format: LinkFormat;
  /** Whether no other vault file has the attachment's name. */
  readonly isNameUnique: boolean;
  /** Vault paths: a relative link must not name another of them. */
  readonly vaultPaths?: readonly string[];
  /** Text shown for the image: a wikilink's alias, a Markdown image's alt. */
  readonly alt?: string;
}

/** Whether the vault has a file at a path, case ignored. */
function vaultHasFile(link: EmbedLink): (path: string) => boolean {
  let taken: Set<string> | undefined;
  return (path) => {
    taken ??= new Set(link.vaultPaths?.map((file) => file.toLowerCase()));
    return taken.has(path.toLowerCase());
  };
}

/** The destination of a Markdown link to the attachment. */
function markdownDestination(link: EmbedLink): string {
  return encodeLinkPath(
    markdownLinkPath({
      target: link.path,
      source: link.notePath,
      format: link.format,
      isNameUnique: link.isNameUnique,
      hasFile: vaultHasFile(link),
    }),
  );
}

/** What a wikilink to the attachment names: its path, or the shortest that is unambiguous. */
function linkTarget(link: EmbedLink): string {
  if (link.format === "relative") {
    const folder = folderOf(link.notePath);
    return relativeLinkPath(folder, link.path, vaultHasFile(link));
  }
  return link.format === "shortest" && link.isNameUnique
    ? nameOf(link.path)
    : link.path;
}

/**
 * The value a property gets for a saved attachment: always a wikilink, as
 * Obsidian writes it, because a property's Markdown link is not a link.
 */
export function propertyLinkFor(link: EmbedLink): string {
  return `[[${linkTarget(link)}]]`;
}

/** The embed a note gets for a saved attachment, as Obsidian would write it. */
export function embedFor(link: EmbedLink): string {
  // `|100` or `|100x80` at the end is the image's size, not its text.
  const size = /\|\d+(?:x\d+)?$/u.exec(link.alt ?? "")?.[0] ?? "";
  // Brackets and pipes in the text would end the link early.
  const alt = (link.alt ?? "")
    .slice(0, (link.alt ?? "").length - size.length)
    .replace(/[[\]|]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!link.useWikilinks) {
    return `![${alt}${size}](${markdownDestination(link)})`;
  }
  const target = linkTarget(link);
  return alt && alt.toLowerCase() !== target.toLowerCase()
    ? `![[${target}|${alt}${size}]]`
    : `![[${target}${size}]]`;
}

/**
 * What a note gets for a file already in its vault, as Obsidian writes a
 * dropped one: an embed of media and PDFs, a link to anything else. It is a
 * Markdown link when the name has a character that would cut a wikilink.
 */
export function linkToFile(link: EmbedLink): string {
  const target = linkTarget(link);
  const useWikilinks = link.useWikilinks && !/[#^|[\]]/u.test(target);
  // The extension alone: a `#` in the name is not the start of a subpath here.
  const extension = extensionOf(link.path);
  if (mediaKind(extension) || extension.toLowerCase() === "pdf") {
    return embedFor({ ...link, useWikilinks });
  }
  const name = withoutNoteExtension(target);
  if (useWikilinks) {
    return `[[${name}]]`;
  }
  return `[${escapeLabel(nameOf(name))}](${markdownDestination(link)})`;
}
