/**
 * What a link to a PDF says about where in it, read from the link's fragment
 * (the text after the first `#`, as written): `page=3`, `page=3&viewrect=…`
 * and Lumiere PDF's passage links. The extension's composition root provides
 * this service from Lumiere PDF's own reader, so a note's views read a link
 * exactly as the viewer opens it and a host without Lumiere PDF simply lacks
 * it. Lumiere owns the interface and Lumiere PDF satisfies it, as it does
 * `PdfOutlines`.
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

declare module "@workshop/core" {
  interface Services {
    /** The root: how Lumiere PDF reads a link's page and passage, where it exists. */
    pdfLinkFragments: PdfLinkFragments;
  }
}
