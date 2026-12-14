import * as vscode from "vscode";
import {
  PdfBacklinkIndex,
  type PdfFile,
} from "../../../shared/pdf-backlink-index";
import { displayPath, type VaultLocations } from "../../workspace-files";
import type { PdfVaults } from "../services";

export type BacklinkLookup = Pick<PdfBacklinkIndex, "hitsFor">;

/** One lookup for the viewer and find_notes_citing_pdf. Only a missing
 * Markdown index starts the background scan. Never mix the two snapshots. */
export function backlinkLookup(
  locations: VaultLocations,
  vaults: PdfVaults,
  discover: (root: string) => PdfBacklinkIndex,
): BacklinkLookup {
  return {
    async hitsFor(file, isFile) {
      const pdf = file.folder
        ? await locations.of(
            vscode.Uri.joinPath(vscode.Uri.parse(file.folder), file.path),
          )
        : file;
      const shared = pdf.folder
        ? await fromMetadata(pdf, vaults, locations)
        : undefined;
      const index = shared ?? discover(pdf.folder);
      const hits = await index.hitsFor(pdf, isFile);
      // Agents need workspace-relative paths even for notes in nested vaults.
      return hits.map((hit) => ({
        ...hit,
        notePath: displayPath(vscode.Uri.parse(hit.noteUri)),
      }));
    },
  };
}

async function fromMetadata(
  pdf: PdfFile,
  vaults: PdfVaults,
  locations: VaultLocations,
): Promise<PdfBacklinkIndex | undefined> {
  const sources = await vaults.sources(pdf.folder, pdf.path);
  if (!sources) {
    return undefined;
  }
  const index = new PdfBacklinkIndex();
  // An enclosing vault also indexes its nested vaults. A note's own root
  // decides what a rooted link means, even if the parent has the same PDF.
  const batchSize = 40;
  for (let at = 0; at < sources.length; at += batchSize) {
    const batch = sources.slice(at, at + batchSize);
    const owners = await Promise.all(
      batch.map(({ noteUri }) => locations.of(vscode.Uri.parse(noteUri))),
    );
    for (const [i, { noteUri, links }] of batch.entries()) {
      const owner = owners[i];
      if (owner?.folder !== pdf.folder) {
        continue;
      }
      if (links) {
        index.replaceLinks(
          { noteUri, folder: owner.folder, notePath: owner.path },
          links,
        );
      } else {
        const bytes = await vscode.workspace.fs
          .readFile(vscode.Uri.parse(noteUri))
          .then(
            (value) => value,
            () => undefined,
          );
        if (bytes) {
          index.replaceNote(
            noteUri,
            owner.path,
            new TextDecoder().decode(bytes),
            owner.folder,
          );
        }
      }
    }
  }
  return index;
}
