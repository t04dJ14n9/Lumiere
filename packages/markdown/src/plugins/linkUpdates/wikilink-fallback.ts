import { encodeLinkPath } from "../../shared/workspace-path";
import { withoutNoteExtension } from "../../shared/vault-path";
import type { LinkSource } from "./link-source";
import { escapeLabel } from "./rename-label";

/**
 * Whether a wikilink can spell `path`. A `#` would start its subpath and a
 * `|` its alias; `]]` would end it early (so would a name ending in `]`, which
 * meets the closing brackets), and `[[` is ambiguous with its opening. Obsidian also
 * lists the caret among characters that may break an internal link.
 */
export function fitsWikilink(path: string): boolean {
  return !/[#|^]|\[\[|\]\]|\]$/u.test(path);
}

/**
 * A wikilink to a name it cannot spell, written as the Markdown link that
 * says the same: the alias becomes the link text (the path when there is
 * none), and the destination is percent-encoded so it reads back to the file.
 * `path` is the file's path with its extension, as a Markdown link names it.
 */
export function wikilinkAsMarkdown(source: LinkSource, path: string): string {
  const embed = source.opening.startsWith("!") ? "!" : "";
  // A table row writes the alias's own pipes `\|`: the text holds plain ones.
  const alias = /^\\?\|(.*)\]\]$/su
    .exec(source.closing)?.[1]
    ?.replace(/\\\|/gu, "|");
  const text = alias ?? `${withoutNoteExtension(path)}${source.subpath}`;
  const block = source.subpath.startsWith("#^");
  const marker = block ? "#^" : "#";
  const fragment = encodeLinkPath(source.subpath.slice(block ? 2 : 1));
  const destination =
    encodeLinkPath(path) + (source.subpath ? `${marker}${fragment}` : "");
  // `|` is escaped in the text and encoded in the destination: the link may
  // sit in a table row, which a bare pipe would split into another cell.
  return `${embed}[${escapeLabel(text)}](${destination})`;
}
