import type { RootContext } from "@workshop/core";
import type { PdfNoteOpener } from "@workshop/pdf/host";

/**
 * Open a note a PDF backlink names the way VSCodian's Backlinks view does,
 * beside the PDF unless a group is named.
 */
export function pdfNoteOpener(root: RootContext): PdfNoteOpener {
  return {
    async open(uri, offset, column) {
      const vaults = root.service("vaults");
      if (!vaults) {
        return false;
      }
      await vaults.open(
        uri,
        column === undefined ? { offset, side: true } : { offset, column },
      );
      return true;
    },
  };
}
