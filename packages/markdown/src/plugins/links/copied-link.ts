import {
  encodeLinkFragment,
  encodeLinkPath,
} from "@workshop/agents/link-destination";
import { escapeLabel, linkPathAsTyped } from "../../shared/link-path";
import { mediaKind } from "../../shared/media-kinds";
import {
  extensionOf,
  isMarkdownPath,
  nameOf,
  splitLinktext,
  splitMarkdownDestination,
  stemOf,
  withoutNoteExtension,
  type Linkpath,
} from "../../shared/vault-path";
import type { VaultIndex } from "../vault/api";

type Vault = Pick<
  VaultIndex,
  "file" | "resolveLink" | "linkText" | "markdownPath"
>;

/** Where Copy Link reads a link and writes its copy. Both are vault paths. */
export interface CopyPlace {
  /** The note that holds the link: an embedded note's link reads from there. */
  holder: string;
  /** The note the reader is in, which the new link is written for. */
  note: string;
  useWikilinks: boolean;
}

/** The parts of a new link: what a wikilink names, and what Markdown writes. */
interface NewLink {
  wiki: string;
  text: string;
  destination: string;
}

/** A link to a file of the vault, in the form "New link format" gives. */
function linkToFound(
  vault: Vault,
  path: string,
  { note, hasSubpath }: { note: string; hasSubpath: boolean },
): NewLink {
  const target = vault.file(path)!;
  const isNote = isMarkdownPath(path);
  const linktext = vault.linkText(target, note);
  // A heading or block of the note itself needs no path.
  const isHere = hasSubpath && path === note;
  // As the link suggestions write it: `.markdown` stays in a wikilink.
  const written =
    target.extension === "markdown" ? `${linktext}.markdown` : linktext;
  return {
    wiki: isHere ? "" : written,
    text: isNote ? stemOf(path) : "",
    destination: isHere ? "" : vault.markdownPath(target, note),
  };
}

/** A link to a file that is not there: its path as written. */
function linkToMissing(path: string): NewLink {
  const extension = extensionOf(path).toLowerCase();
  const isFile =
    mediaKind(path) !== undefined ||
    ["pdf", "canvas", "base"].includes(extension);
  const named = withoutNoteExtension(path);
  return {
    wiki: named,
    text: isFile ? "" : nameOf(named),
    destination: linkPathAsTyped(
      isFile || isMarkdownPath(path) ? path : `${path}.md`,
    ),
  };
}

/** `#A#B` or `#^id` as a Markdown destination writes it. */
function encodeSubpath(subpath: string): string {
  if (!subpath) {
    return "";
  }
  const parts = subpath
    .slice(1)
    .split("#")
    .map((part) =>
      part.startsWith("^")
        ? `^${encodeLinkFragment(part.slice(1))}`
        : encodeLinkFragment(part),
    );
  return `#${parts.join("#")}`;
}

/**
 * What Copy Link puts on the clipboard, as Obsidian does: a new link to the
 * same target, never the source's own text. No display text, alias or `!`;
 * the heading or block as the source wrote it.
 */
export function copiedLink(
  vault: Vault,
  link: { href: string; wiki: boolean },
  { holder, note, useWikilinks }: CopyPlace,
): string {
  const { path, subpath }: Linkpath = link.wiki
    ? splitLinktext(link.href.split("|")[0]!)
    : splitMarkdownDestination(link.href);
  const found = path
    ? vault.resolveLink(path, holder, link.wiki ? "wikilink" : "markdown")?.path
    : holder;
  const written =
    found === undefined
      ? linkToMissing(path)
      : linkToFound(vault, found, { note, hasSubpath: subpath !== "" });
  // A wikilink cannot hold these, so such a name is linked in Markdown.
  if (useWikilinks && !/[#^|[\]]/u.test(written.wiki)) {
    return `[[${written.wiki}${subpath}]]`;
  }
  return `[${escapeLabel(written.text)}](${encodeLinkPath(written.destination)}${encodeSubpath(subpath)})`;
}
