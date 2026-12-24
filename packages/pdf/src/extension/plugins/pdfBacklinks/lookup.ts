import * as vscode from "vscode";
import {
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
      const { vault, notes, hasFile } = await vaults.linksTo(uri.toString());
      // Outside every workspace folder `displayPath` is the disk path, which
      // is what a link to that PDF names.
      const pdf = vault
        ? { folder: vault.root, path: vault.path }
        : { folder: "", path: displayPath(uri) };
      // Agents need workspace-relative paths even for notes in nested vaults.
      return pdfBacklinkHits(pdf, notes, hasFile).map((hit) => ({
        ...hit,
        notePath: displayPath(vscode.Uri.parse(hit.noteUri)),
      }));
    },
  };
}
