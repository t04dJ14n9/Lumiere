import {
  linkpathOf,
  linkSyntax,
  vaultLinks,
} from "../../markdown/metadata/linkpaths";
import { splitLinktext, type LinkSyntax } from "../../shared/vault-path";
import type { Backlink, VaultIndex } from "../vault/api";

/**
 * Whether a link written in `source` opens the PDF at `pdfPath`, as the vault
 * resolves it: the index tries the places a click does first, and its other
 * match is where a click goes when those hold nothing (`markdownFallback`), so
 * a bare name reaches a PDF in any folder.
 */
export function linksToPdf(
  index: VaultIndex,
  pdfPath: string,
): (source: string) => (linkpath: string, syntax: LinkSyntax) => boolean {
  return (source) => (linkpath, syntax) =>
    index.resolveLink(linkpath, source, syntax)?.path === pdfPath;
}

/**
 * The notes that link to the PDF at `pdfPath`, each with how many of its
 * links do, from the notes' parsed links: no note is read. `keep` narrows the
 * links, by their fragment.
 */
export function pdfBacklinks(
  index: VaultIndex,
  pdfPath: string,
  keep: (fragment: string) => boolean = () => true,
): Backlink[] {
  const isTarget = linksToPdf(index, pdfPath);
  return index.backlinks(pdfPath).flatMap(({ path }) => {
    const metadata = index.metadata(path);
    if (!metadata) {
      return [];
    }
    const isLink = isTarget(path);
    const count = vaultLinks(metadata).filter(
      (link) =>
        isLink(linkpathOf(link)!, linkSyntax(link)) &&
        keep(splitLinktext(link.link).subpath.slice(1)),
    ).length;
    return count > 0 ? [{ path, count }] : [];
  });
}
