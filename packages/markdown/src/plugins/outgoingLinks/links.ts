import type { LinkMetadata, NoteMetadata } from "../../markdown/metadata";
import { isInternalLink, linkSyntax } from "../../markdown/metadata/linkpaths";
import {
  splitLinktext,
  splitMarkdownDestination,
  withoutNoteExtension,
  type Linkpath,
  type LinkSyntax,
} from "../../shared/vault-path";
import type { VaultFile, VaultIndex } from "../vault/api";

/** One destination a note links to: a file or a missing name, with one `#…` part. */
export interface OutgoingLink {
  /** Tells destinations apart, and stays the same from one refresh to the next. */
  key: string;
  /** The path as the first link to it writes it; empty in `[[#Heading]]`. */
  written: string;
  /** The `#…` part, or empty. */
  subpath: string;
  /**
   * The text after the `#` as that link writes it, still encoded in a Markdown
   * link: what a click on the link itself passes on.
   */
  fragment: string;
  /** Absent when no file matches. */
  file?: VaultFile;
}

/**
 * The destinations the note at `source` links to, once each, in the order
 * they first appear: those of its properties, then those of its text.
 */
export function outgoingDestinations(
  index: VaultIndex,
  source: string,
): OutgoingLink[] {
  const note = index.metadata(source);
  if (!note) {
    return [];
  }
  const found = new Map<string, OutgoingLink>();
  for (const link of writtenLinks(note)) {
    const syntax = linkSyntax(link);
    const parts = linkParts(link.link, syntax);
    if (!parts || (!parts.path && !parts.subpath)) {
      continue;
    }
    const { path, subpath } = parts;
    const file = index.resolveLink(path, source, syntax);
    const key = JSON.stringify(
      file ? [file.path, subpath] : [withoutNoteExtension(path), subpath, null],
    );
    if (!found.has(key)) {
      const fragment = splitLinktext(link.link).subpath.slice(1);
      const written = path;
      found.set(key, {
        key,
        written,
        subpath,
        fragment,
        ...(file && { file }),
      });
    }
  }
  return [...found.values()];
}

function linkParts(link: string, syntax: LinkSyntax): Linkpath | undefined {
  if (syntax === "wikilink") {
    return splitLinktext(link);
  }
  // As Obsidian, no link whose destination does not decode (`100%.md`).
  return decodes(link) ? splitMarkdownDestination(link) : undefined;
}

function decodes(text: string): boolean {
  try {
    decodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
}

/** In the order written: properties are at the top, so theirs come first. */
function writtenLinks(note: NoteMetadata): LinkMetadata[] {
  return [...note.frontmatterLinks, ...note.links, ...note.embeds]
    .filter(isInternalLink)
    .sort((a, b) => a.position.start.offset - b.position.start.offset);
}
