import {
  isExternalLink,
  splitLinktext,
  splitMarkdownDestination,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { LinkMetadata, NoteMetadata } from "./types";

/** Wikilinks keep their brackets; every other vault link is Markdown. */
export function linkSyntax(link: Pick<LinkMetadata, "original">): LinkSyntax {
  return /^!?\[\[/.test(link.original) ? "wikilink" : "markdown";
}

/** Whether a link is an embed (`![[a.pdf]]`, `![alt](a.pdf)`): the note shows what it names. */
export function isEmbed(link: Pick<LinkMetadata, "original">): boolean {
  return link.original.startsWith("!");
}

/**
 * Whether a link leads to a place in the vault, this note included: a
 * wikilink, or a Markdown link or image whose destination is not a URL.
 * An autolink is an address, not such a link.
 */
export function isInternalLink(link: LinkMetadata): boolean {
  return (
    !link.original.startsWith("<") &&
    (linkSyntax(link) === "wikilink" || !isExternalLink(link.link))
  );
}

/**
 * The vault path a link names, as written and without its `#subpath`, or
 * `undefined` for external URLs and in-note links (`#Heading`). A wikilink
 * is a vault path or alias, so a colon is part of the name. Markdown and
 * autolink destinations still treat a scheme as external. Markdown
 * destinations are percent-decoded after the split, so `a%23b.md` names the
 * file `a#b.md`; wikilinks are taken as they are.
 */
export function linkpathOf(link: LinkMetadata): string | undefined {
  const syntax = linkSyntax(link);
  if (syntax !== "wikilink" && isExternalLink(link.link)) {
    return undefined;
  }
  const { path } =
    syntax === "wikilink"
      ? splitLinktext(link.link)
      : splitMarkdownDestination(link.link);
  return path || undefined;
}

/** Every link that can name a vault file: links, embeds and property links. */
export function vaultLinks(metadata: NoteMetadata): LinkMetadata[] {
  return [
    ...metadata.links,
    ...metadata.embeds,
    ...metadata.frontmatterLinks,
  ].filter((link) => linkpathOf(link) !== undefined);
}
