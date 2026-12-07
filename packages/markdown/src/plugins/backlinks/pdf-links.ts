import { t } from "@workshop/l10n";
import {
  isEmbed,
  linkpathOf,
  linkSyntax,
  vaultLinks,
} from "../../markdown/metadata/linkpaths";
import { fileAtLinkLocation } from "../../shared/link-location";
import { parsePdfLinkFragment } from "../../shared/pdf-link-fragment";
import { nameOf, type LinkSyntax } from "../../shared/vault-path";
import type { Backlink, VaultIndex } from "../vault/api";

/** How much of a quoted passage a row shows. */
const QUOTE_LENGTH = 60;

/**
 * Whether a link written in `source` opens the PDF at `pdfPath`. A Markdown
 * link opens the file a click does: `linkLocation`'s folders in order, and no
 * other; the index would take any file of that name. A Markdown embed shows
 * the file the vault resolves it to, as the embed loader (`NoteResources`)
 * looks first, and a wikilink resolves as the vault resolves it.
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
 * The notes that link to the PDF at `pdfPath`, each with how many of its links
 * do, from the notes' parsed links: no note is read. The index puts a link to
 * a bare name under whichever file of that name it resolves to, so the notes
 * to look at are those of every file with this name, their links resolved
 * again with `linksToPdf`.
 */
export function pdfBacklinks(index: VaultIndex, pdfPath: string): Backlink[] {
  const name = nameOf(pdfPath).toLowerCase();
  const sources = new Set<string>();
  for (const file of index.files()) {
    if (nameOf(file.path).toLowerCase() === name) {
      for (const backlink of index.backlinks(file.path)) {
        sources.add(backlink.path);
      }
    }
  }
  const isTarget = linksToPdf(index, pdfPath);
  const backlinks: Backlink[] = [];
  for (const path of sources) {
    const isLink = isTarget(path);
    const metadata = index.metadata(path);
    const count = metadata
      ? vaultLinks(metadata).filter((link) =>
          isLink(linkpathOf(link)!, linkSyntax(link), isEmbed(link)),
        ).length
      : 0;
    if (count > 0) {
      backlinks.push({ path, count });
    }
  }
  return backlinks.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/**
 * What a link's fragment adds to its row: the page it names, and the passage
 * it quotes, shortened. Nothing for a link that names neither.
 */
export function pdfLinkDescription(
  fragment: string | undefined,
): string | undefined {
  const { page, quote } = parsePdfLinkFragment(fragment ?? "");
  const parts = [
    page === undefined ? undefined : t("p. {0}", page),
    quote === undefined ? undefined : `“${shortened(quote)}”`,
  ].filter((part) => part !== undefined);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

function shortened(quote: string): string {
  const letters = [...quote];
  return letters.length > QUOTE_LENGTH
    ? `${letters.slice(0, QUOTE_LENGTH).join("").trimEnd()}…`
    : quote;
}
