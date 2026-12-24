# Backlinks

Shows which notes link to the active note or PDF, with the line of each
link, and for a note the notes that mention it by name without a link. The
status bar shows how many links point to it (for a PDF, how many notes), as do
the section headers once their mentions are counted. This is Obsidian's **Backlinks**
core plugin, on by default as it is there, and it also follows a PDF.

## How it works

The view is one view that follows the tab in front: a note, in this editor or
the text editor, or a PDF (VSCodian PDF's viewer or any editor on a `.pdf`
file in a vault). It says to open a note or PDF when the active tab is neither.
The status bar's count shows beside a VSCodian note, not beside a text editor
of it, and beside any tab of a PDF. Linked
mentions come from the vault index (`vault.backlinks`), which inverts each
note's resolved links (the count adds up the links of every other note); the
lines are found by parsing each linking note's
current text. A linking note's row starts open, showing its lines, and its
name opens the note at the first of them. Unlinked mentions are computed only when that section is
expanded: every other note, one that already links here included, is searched for the
note's basename and aliases as whole words, outside properties and links to
places in the vault (code, comments, headings and external links are
searched). Tibetan, kana, Han and Korean characters join no word, so such a
name, of one character too, is found inside running text, as in Obsidian.
The view refreshes after every typing pause, so each note's lines are kept
while its text cannot have changed (its `VaultIndex.revision` is the one
taken before the text was read) and for the same names; the lines of linking
notes are kept the same way until the vault's files or links change. A pause
reads and parses only what changed.

For a PDF, the linking notes come from the notes' parsed links, so listing
them reads no note; a note's row starts closed, and its text is read when the
row is expanded. Each line
leads with the page (`p. 3`) and, when the link quotes a passage, the passage,
shortened, then the line itself (a narrow side bar would cut the page off the
end of a long line); a link with a page only is listed too. Clicking a line opens the
note at the link. The page and passage are read by VSCodian PDF's own reader
(the `pdfLinkFragments` service), so the view reads a link as the viewer does.
A Markdown link counts when a click on it opens the PDF: the first place
`linkCandidatePaths` names that holds a file, and no other (the index also
resolves a bare name to any file of that name when a click would find none).
A Markdown embed (`![x](a.pdf)`) counts where the vault resolves it, as the
embed loader shows it, and a wikilink as the vault resolves it. There are no
Unlinked mentions for a PDF.

The plugin starts after the first note opens, like the other deferred window
features, and also when a PDF is in front, since a window that only reads
PDFs opens no note (`startForPdf` in `host/workbench-features.ts`; the other
deferred plugins still wait for a note). A PDF already in front when the
window activates is looked at only after activation, so activation reads
nothing and starts nothing: the vault is indexed, in the background, when the
first note or PDF is located.

## Files

- `host.ts`: the plugin: view, status bar, refresh and the open command.
- `tree.ts`: the view's tree for one note or PDF.
- `sort.ts`: Obsidian's sort orders for the listed notes.
- `pdf-links.ts`: the notes that link to a PDF, and which links open it.
- What each link says (page, quoted passage): `src/shared/pdf-link-fragments.ts`
  (shared with Forward Links).
- `unlinked-cache.ts`: the mention lines found in each note, linked and unlinked, kept until they may have changed.
- Linked/unlinked mention line matching lives in `src/markdown/mentions.ts` (shared with Forward links).
- `manifest.ts`: the view contribution.

## Services, events and settings

- Injects the host services `settings`, `hostCommands`, `views` and `activeEditor`, plus `vaults`, and optionally `pdfLinkFragments` (the extension's root provides it from VSCodian PDF; without it a PDF's rows name no page). Listens to `vault/resolved`.
- Settings: `vscodian.markdown.plugins.backlinks.enabled` (default true);
  `vscodian.markdown.backlinks.sortOrder` (default `alphabetical`);
  `vscodian.markdown.backlinks.extraContext` (default false).

## Limits and differences from Obsidian

- The view is a section of the VSCodian activity-bar container rather than an
  Obsidian sidebar pane. File lists
  honour Obsidian sortOrder for file name and modified time (title-bar
  cycle), names compared numerically as Obsidian compares them ("Note 2"
  before "Note 10"); created-time sorts are omitted because the vault index stores
  mtime only. "Show more context" matches Obsidian's extraContext (adjacent
  lines; off by default; view title toggle +
  `vscodian.markdown.backlinks.extraContext`).
- A Markdown link to a PDF that a click cannot open (a bare name that is
  neither beside the note nor at the vault root, or one written in another
  letter case than the file's name) is not listed, though a wikilink to the
  same file is. Reference-style links (`[text][ref]`) and Markdown links in
  properties are not in the index's parsed links, so they are not listed. A PDF
  in a hidden folder is not in the index and shows none. Another attachment
  type has no Backlinks.
- Unlinked mentions read every candidate note when expanded, which takes a
  moment in large vaults. Excluded files are skipped, as in Obsidian.
