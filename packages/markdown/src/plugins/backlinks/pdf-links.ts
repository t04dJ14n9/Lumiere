import {
  isEmbed,
  linkpathOf,
  linkSyntax,
  vaultLinks,
} from "../../markdown/metadata/linkpaths";
import { fileAtLinkLocation } from "../../shared/link-location";
import type { LinkSyntax } from "../../shared/vault-path";
import type { Backlink, VaultIndex } from "../vault/api";

/**
 * Whether a link written in `source` opens the PDF at `pdfPath`. A Markdown
 * link opens the file a click does, and no other: the index also resolves a
 * bare name to any file of that name when the click would find none. A
 * Markdown embed shows the file the vault resolves it to, as the embed loader
 * (`NoteResources`) looks first, and a wikilink resolves as the vault does.
 */
export function linksToPdf(
  index: VaultIndex,
  pdfPath: string,
): (
  source: string,
) => (linkpath: string, syntax: LinkSyntax, embed: boolean) => boolean {
  return (source) => (linkpath, syntax, embed) => {
    const file =
      syntax === "markdown" && !embed
        ? fileAtLinkLocation(index, linkpath, source)
        : index.resolveLink(linkpath, source, syntax);
    return file?.path === pdfPath;
  };
}

/**
 * The notes that link to the PDF at `pdfPath`, each with how many of its
 * links do, from the notes' parsed links: no note is read. The index lists
 * every note whose link it resolves to the PDF, which is a superset of the
 * links a click opens it by, so each is checked again with `linksToPdf`.
 */
export function pdfBacklinks(index: VaultIndex, pdfPath: string): Backlink[] {
  const isTarget = linksToPdf(index, pdfPath);
  return index.backlinks(pdfPath).flatMap(({ path }) => {
    const metadata = index.metadata(path);
    if (!metadata) {
      return [];
    }
    const isLink = isTarget(path);
    const count = vaultLinks(metadata).filter((link) =>
      isLink(linkpathOf(link)!, linkSyntax(link), isEmbed(link)),
    ).length;
    return count > 0 ? [{ path, count }] : [];
  });
}
