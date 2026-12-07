# Backlinks

Shows which notes link to the active note or PDF, with the line of each link,
and for a note the notes that mention it by name without a link. The status
bar shows how many notes link to it. This is Obsidian's **Backlinks** core
plugin.

## How it works

The view follows the active tab, in this editor or the text editor: a note, or
a PDF (Lumiere PDF's viewer or any editor on a `.pdf` file in a vault). Linked
mentions come from the vault index (`vault.backlinks`), which inverts each
note's resolved links; the lines are found by parsing each linking note's
current text. Unlinked mentions are computed only when that section is
expanded: every note that does not already link here is searched for the
note's basename and aliases as whole words, outside links and properties.
The view refreshes after every typing pause, so each note's lines are kept
while its text cannot have changed (its `VaultIndex.revision` is the one
taken before the text was read) and for the same names; a pause reads and
parses only what changed.

For a PDF, the linking notes come from the notes' parsed links, so listing
them reads no note; a note's text is read when its row is expanded, and its
rows show the page (`p. 3`) and, for a `#:~:text=` passage link, the quoted
passage, shortened. A Markdown link counts when a click on it opens the PDF:
the note's folder and the vault root, in `linkLocation`'s order, and no other
file. A Markdown embed (`![x](a.pdf)`) counts where the vault resolves it, as
the embed loader shows it. The index resolves a bare name to any file of that name, so it can put
a note under the wrong one of two PDFs with the same name; the view asks the
index only for the notes to look at and resolves their links again. A
wikilink resolves as the vault resolves it. There are no Unlinked mentions
for a PDF.

## Files

- `host.ts`: the plugin: view, status bar, refresh and the open command.
- `tree.ts`: the view's tree for one note or PDF.
- `pdf-links.ts`: the notes that link to a PDF and what each link says (page, quoted passage).
- `unlinked-cache.ts`: the unlinked mentions found in each note, kept until its text may have changed.
- Linked/unlinked mention line matching lives in `src/markdown/mentions.ts` (shared with Forward links); a PDF link's fragment is read by `src/shared/pdf-link-fragment.ts`.
- `manifest.ts`: the view contribution.

## Services, events and settings

- Injects the host services `settings`, `hostCommands`, `views` and `activeEditor`, plus `vaults`. Listens to `vault/resolved`.
- Settings: `lumiere.markdown.plugins.backlinks.enabled`;
  `lumiere.markdown.backlinks.sortOrder` (default `alphabetical`);
  `lumiere.markdown.backlinks.extraContext` (default false).

## Limits and differences from Obsidian

- The view is a section of the Lumiere activity-bar container rather than a
  sidebar pane, on by default as in Obsidian. File lists
  honour Obsidian sortOrder for file name and modified time (title-bar
  cycle), names compared numerically as Obsidian compares them ("Note 2"
  before "Note 10"); created-time sorts are omitted because the vault index stores
  mtime only. "Show more context" matches Obsidian's extraContext (adjacent
  lines; off by default; view title toggle +
  `lumiere.markdown.backlinks.extraContext`).
- A Markdown link to a PDF that a click cannot open (a bare name that is
  neither beside the note nor at the vault root, or one written in another
  letter case than the file's name) is not listed, though the index, the
  Vault Graph and a wikilink resolve it. Reference-style links
  (`[text][ref]`) and Markdown links in properties are not in the index's
  parsed links, so they are not listed. A PDF in a hidden folder is not in
  the index and shows none. Another attachment type has no Backlinks.
- Unlinked mentions read every candidate note when expanded, which takes a
  moment in large vaults. Excluded files are skipped, as in Obsidian.
