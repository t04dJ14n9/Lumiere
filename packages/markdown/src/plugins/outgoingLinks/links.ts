import { markdownParser } from "../../markdown/dialect/parser";
import { linkDestination, wikiTarget } from "../../markdown/html/helpers";
import type { NoteMetadata } from "../../markdown/metadata";
import { isInternalLink, linkSyntax } from "../../markdown/metadata/linkpaths";
import {
  isExternalLink,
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

interface Link {
  link: string;
  syntax: LinkSyntax;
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
  for (const link of [...propertyLinks(note.frontmatter), ...textLinks(note)]) {
    const parts = linkParts(link);
    if (!parts || (!parts.path && !parts.subpath)) {
      continue;
    }
    const { path, subpath } = parts;
    const file = index.resolveLink(path, source, link.syntax);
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

function linkParts({ link, syntax }: Link): Linkpath | undefined {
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

function textLinks(note: NoteMetadata): Link[] {
  return [...note.links, ...note.embeds]
    .filter(isInternalLink)
    .sort((a, b) => a.position.start.offset - b.position.start.offset)
    .map((link) => ({ link: link.link, syntax: linkSyntax(link) }));
}

/**
 * The property values that are wholly one link (an embed is not one), at any
 * depth, in the order written. Read from the parsed values: the index keeps no Markdown links of
 * properties.
 */
function propertyLinks(value: unknown, seen = new Set<object>()): Link[] {
  if (typeof value === "string") {
    const link = wholeLink(value);
    return link ? [link] : [];
  }
  // A YAML alias can point back at a list that holds it.
  if (typeof value !== "object" || value === null || seen.has(value)) {
    return [];
  }
  seen.add(value);
  return Object.values(value).flatMap((item) => propertyLinks(item, seen));
}

function wholeLink(value: string): Link | undefined {
  const wiki = /^\[\[([^\]\n]+)\]\]$/.exec(value);
  if (wiki) {
    return { link: wikiTarget(wiki[1]!).target, syntax: "wikilink" };
  }
  if (!value.endsWith(")")) {
    return undefined;
  }
  const node = markdownParser.parse(value).topNode.firstChild?.firstChild;
  const isWhole =
    node?.name === "Link" && node.from === 0 && node.to === value.length;
  const url = isWhole ? node.getChild("URL") : null;
  if (!url) {
    return undefined;
  }
  const link = linkDestination(value.slice(url.from, url.to));
  return isExternalLink(link) ? undefined : { link, syntax: "markdown" };
}
