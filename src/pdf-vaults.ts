import type { RootContext } from "@workshop/core";
import type { PdfVaults } from "@workshop/pdf/host";

/**
 * Read the same inverted link map as Markdown's Backlinks view. This reads
 * only a vault that already exists and never starts a Markdown parser itself,
 * so it cannot mistake a parent vault's snapshot for the nested vault's; with
 * no vault it answers `undefined` and the viewer scans for itself. Backlinks,
 * which is on by default, does start the vault when a PDF is in front (it
 * lists the PDF's notes), after activation; the overlays read that vault once
 * it has been built, and meanwhile the viewer's own scan serves them. An empty
 * result is authoritative.
 */
export function pdfVaults(
  root: RootContext,
  dirtyNotes: () => readonly string[] = () => [],
): PdfVaults {
  return {
    async sources(folder, path) {
      const vault = root
        .service("vaults")
        ?.all()
        .find(({ index }) => index.root === folder);
      if (!vault) {
        return undefined;
      }
      // A vault still being built answers nothing yet, so the viewer's own
      // scan serves the overlays meanwhile; the viewer asks again when the
      // vault resolves (`onChange`).
      const { index } = vault;
      if (!index.isComplete || !index.file(path)) {
        return undefined;
      }
      await vault.settled();
      if (!index.isComplete || !index.file(path)) {
        return undefined;
      }
      // The live index can both add and remove links in an unsaved note.
      // The PDF viewer and MCP report saved citations only.
      const dirty = new Set<string>();
      const sources = [];
      for (const uri of dirtyNotes()) {
        const local = vault.pathOf(uri);
        const file = local && index.file(local);
        if (file) {
          dirty.add(file.path);
          sources.push({ noteUri: file.uri });
        }
      }
      for (const backlink of index.backlinks(path)) {
        const file = index.file(backlink.path);
        const note = index.metadata(backlink.path);
        if (!file || !note || dirty.has(backlink.path)) {
          continue;
        }
        const links = [...note.links, ...note.embeds]
          .filter(({ original }) => /^!?\[(?!\[)/.test(original))
          .map(({ link, original, position }) => ({
            target: link,
            // The viewer jumps to the opening bracket, including for images.
            linkOffset:
              position.start.offset + (original.startsWith("!") ? 1 : 0),
          }))
          .sort((a, b) => a.linkOffset - b.linkOffset);
        sources.push({ noteUri: file.uri, links });
      }
      return sources;
    },
    onChange(listener) {
      const changed = root.on("vault/changed", listener);
      const resolved = root.on("vault/resolved", listener);
      return async () => {
        await changed();
        await resolved();
      };
    },
  };
}
