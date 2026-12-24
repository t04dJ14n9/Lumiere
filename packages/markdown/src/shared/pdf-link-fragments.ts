import type { Disposer } from "@workshop/core";
import { t } from "@workshop/l10n";

/** VSCodian PDF's public command (in this extension): open a PDF at a location. */
export const PDF_OPEN_LOCATION_COMMAND = "vscodian.pdf.openLocation";

/**
 * What of a link's fragment goes to that command: all of it when it names a
 * page, else nothing (Obsidian ignores those too), so the PDF opens where it
 * was left.
 */
export function pdfLocationOf(fragment: string): string {
  return /(^|&)page=\d+(&|#|:|%3A|$)/i.test(fragment) ? fragment : "";
}

/** The page the reader is on, for views that follow it. */
export interface PdfReading {
  /** 1-based; undefined while the PDF in front has not said. */
  page(pdfUri: string): number | undefined;
  onChange(listener: () => void): Disposer;
}

/** How much of a quoted passage a row shows. */
const QUOTE_LENGTH = 60;

/**
 * What a link to a PDF says about where in it, read from the link's fragment
 * (the text after the first `#`, as written): `page=3`, `page=3&viewrect=…`
 * and VSCodian PDF's passage links. The extension's composition root provides
 * this service from VSCodian PDF's own reader, so a note's views read a link
 * exactly as the viewer opens it. VSCodian owns the interface and VSCodian
 * PDF satisfies it, as it does `PdfOutlines`.
 */
export interface PdfLinkFragment {
  /** 1-based page, when the link names one. */
  readonly page?: number;
  /** The quoted passage of a text fragment, on one line; `start … end` when it has an end. */
  readonly quote?: string;
}

export interface PdfLinkFragments {
  read(fragment: string): PdfLinkFragment;
}

/**
 * What a link's fragment adds to its row in a view: the page it names and the
 * passage it quotes, shortened. Nothing for a link that names neither, and
 * nothing without VSCodian PDF's reader to say what a fragment means.
 */
export function pdfLinkDescription(
  fragments: PdfLinkFragments | undefined,
  fragment: string | undefined,
): string | undefined {
  if (!fragments || fragment === undefined) {
    return undefined;
  }
  const { page, quote } = fragments.read(fragment);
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

declare module "@workshop/core" {
  interface Services {
    /** The root: how VSCodian PDF reads a link's page and passage, where it exists. */
    pdfLinkFragments: PdfLinkFragments;
    /** The root: where the reader is in a PDF, where VSCodian PDF shows it. */
    pdfReading: PdfReading;
  }
}
