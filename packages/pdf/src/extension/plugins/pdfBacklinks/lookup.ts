import * as vscode from "vscode";
import {
  outsidePdfHits,
  pdfBacklinkHits,
  type PdfBacklinkHit,
} from "../../../shared/pdf-backlink-index";
import { displayPath } from "../../workspace-files";
import type { PdfVaults } from "../services";

/** The links to a PDF, for its viewer and `find_notes_citing_pdf`. */
export interface BacklinkLookup {
  hitsFor(pdf: vscode.Uri): Promise<PdfBacklinkHit[]>;
}

export function backlinkLookup(vaults: PdfVaults): BacklinkLookup {
  return {
    async hitsFor(uri) {
      const { path, notes } = await vaults.linksTo(uri.toString());
      const hits =
        path === undefined
          ? outsidePdfHits(displayPath(uri), notes)
          : pdfBacklinkHits(path, notes);
      // Agents need workspace-relative paths even for notes in nested vaults.
      return hits.map((hit) => ({
        ...hit,
        notePath: displayPath(vscode.Uri.parse(hit.noteUri)),
      }));
    },
  };
}
