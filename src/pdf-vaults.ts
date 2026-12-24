import type { RootContext, Services } from "@workshop/core";
import {
  isInternalLink,
  linkpathOf,
  linkSyntax,
} from "@workshop/markdown/linkpaths";
import type { PdfVaults } from "@workshop/pdf/host";

type Vaults = Services["vaults"];
type Vault = ReturnType<Vaults["all"]>[number];
type LinkMetadata = Parameters<typeof linkpathOf>[0];
type LinkingNote = Awaited<ReturnType<PdfVaults["linksTo"]>>["notes"][number];

/**
 * The links to a PDF, from the same vault index as Markdown's Backlinks view,
 * so unsaved edits of open notes count. A PDF's vault is started here when
 * nothing has started it yet. A PDF the index does not list (in a hidden or
 * excluded folder) has no note linking to it.
 */
export function pdfVaults(root: RootContext): PdfVaults {
  return {
    async linksTo(pdfUri) {
      const vaults = root.service("vaults");
      const located = await vaults?.locate(pdfUri);
      return vaults && located
        ? linksInVault(vaults, located)
        : linksInOpenVaults(vaults?.all() ?? []);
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

async function linksInVault(
  vaults: Vaults,
  { vault, path }: { vault: Vault; path: string },
) {
  // A vault still being built knows only some of the links.
  await vault.settled();
  const { index } = vault;
  const notes = await Promise.all(
    index.backlinks(path).map(async (backlink) => {
      const note = linkingNote(index, backlink.path, (link) => {
        const linkpath = linkpathOf(link);
        return (
          linkpath !== undefined &&
          index.resolveLink(linkpath, backlink.path, linkSyntax(link))?.path ===
            path
        );
      });
      // An enclosing vault also indexes a nested vault's notes, but their
      // links are read from their own root.
      return note && (await vaults.rootOf(note.noteUri)) === index.root
        ? [note]
        : [];
    }),
  );
  return { path, notes: notes.flat() };
}

/**
 * For a PDF outside every workspace folder, which a note of any folder can
 * name by its absolute path: the notes of the vaults that are already open.
 */
async function linksInOpenVaults(vaults: readonly Vault[]) {
  await Promise.all(vaults.map((vault) => vault.settled()));
  const notes = new Map<string, LinkingNote>();
  for (const { index } of vaults) {
    for (const { path } of index.files()) {
      const note = linkingNote(index, path);
      if (note) {
        notes.set(note.noteUri, note);
      }
    }
  }
  return { notes: [...notes.values()] };
}

/** The note's links and embeds that name a PDF, and `opens`, if any. */
function linkingNote(
  index: Vault["index"],
  path: string,
  opens: (link: LinkMetadata) => boolean = () => true,
): LinkingNote | undefined {
  const file = index.file(path);
  const metadata = index.metadata(path);
  if (!file || !metadata) {
    return undefined;
  }
  const links = [
    ...metadata.frontmatterLinks,
    ...metadata.links,
    ...metadata.embeds,
  ]
    .filter(
      // `[label](target)`, `[[target]]` and their embeds: no autolinks.
      (link) =>
        /\.pdf/i.test(link.link) && /^!?\[/.test(link.original) && opens(link),
    )
    .map(({ link, original, position }) => ({
      target: link,
      // The viewer jumps to the opening bracket, including for images.
      linkOffset: position.start.offset + (original.startsWith("!") ? 1 : 0),
    }))
    .sort((a, b) => a.linkOffset - b.linkOffset);
  return links.length
    ? { noteUri: file.uri, notePath: file.path, links }
    : undefined;
}
