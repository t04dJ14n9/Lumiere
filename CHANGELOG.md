# Changelog

## 0.2.3 (2026-12-22)

- Markdown: Long property values (objects, lists and text) now scroll inside
  a lower box, so the note's body stays near the top. The limit is the same
  while you edit.

## 0.2.2 (2026-12-22)

- Use the quartz logo at 512 pixels for the Marketplace listing.

## 0.2.1 (2026-12-22)

- Install VSCodian as `t04dj14n9.vscodian-editor` from the Visual Studio Marketplace.

## 0.2.0 (2026-12-22)

- Markdown: Scroll to the end of long link previews, see the destination
  above the text, and optionally preview without holding Ctrl or Cmd.
  Escape cancels pending previews and cards open away from the link.
- VSCodian takes over Markdown and PDF editing under its own extension ID.
- Markdown: Open the resource map, project overviews, maps and logs from
  the Projects sidebar in a compatible vault. Archived projects stay folded.
- Markdown: Keep the moving caret below pinned headings and scroll before it reaches the bottom edge.
- Markdown: Moving straight from one link to another now opens the second
  preview even when the pointer stays still.
- Markdown: Projects updates immediately when an exclusion hides or restores
  a project or the shared map.
- Markdown: Folder links open the folder’s `index.md` by default. Set
  `vscodian.markdown.links.folderNote` to another filename to open that note.
  An empty setting or a missing note reveals the folder in Explorer.

## 0.1.64 (2026-12-21)

- Markdown: Properties now recognizes objects and lists containing objects
  as JSON. Click a value to edit it as JSON and save it as YAML. Tagged
  and recursive values can be replaced directly in the YAML editor.

## 0.1.63 (2026-12-21)

- Markdown: Properties shows objects and lists of objects in full as
  pretty-printed JSON. Long lines wrap without horizontal scrolling.
  Tag and list pills show the bottoms of letters like g and y.

## 0.1.62 (2026-12-21)

- PDF: **Breaking change.** Reader bookmarks have been removed. Use highlights,
  **Copy Link for Notes**, and the remembered reading position instead.
- PDF: **Breaking change.** Annotation files now contain plain EmbedPDF bundles
  (`embedpdf/annotations`), named by the PDF's SHA-256. Lumiere no longer reads
  annotation files written by Lumiere 0.1.61 or earlier and leaves them untouched;
  new annotations on such a PDF are not saved until its old file is removed.
- Markdown: a fenced `base` block now shows its base (table, cards or list)
  in the note, as in Obsidian, with the note that holds it as the base's
  `this`, instead of plain code. A note without one loads nothing more.
- Markdown: moving a note keeps links that still reach the same file.
  If a link would break or open another file, Lumiere checks the replacement
  in the selected link format and uses the vault path when needed. A link
  to a root file can use `/X.md` to distinguish it from a new neighbour.
- Markdown: clicking `assets/image.png` now tries the vault root, the note's
  folder and then the indexed path suffix, so the link can still open
  `old/assets/image.png` after the note moves. Relative paths drop any
  `..` above the vault root. The folder links `.`, `..`, `./` and `../`
  name no note, so moving a note leaves them unchanged even when a note
  shares the folder's name.

## 0.1.61 (2026-12-17)

- Markdown: Vim's `u` no longer takes one round trip per typed character
  after an insert. In Vim's insert mode the first key reaches the document at
  once and the rest follow when you pause for a second, leave insert mode,
  save or undo, and at most 1.5 seconds after the last send, so a text editor beside
  the note sees that typing a moment later.
- Markdown: the note's right-click Insert submenu now lists what Obsidian's
  does (Footnote, Table, Callout and Horizontal Rule, then Code Block and
  Math Block) after Link.

## 0.1.60 (2026-12-17)

- Markdown: a **Local Graph** pane in the Lumiere side bar draws the note in
  front and its neighbours, as Obsidian's local graph does, and follows you
  from note to note. Its **Filters** are Obsidian's: search, Tags,
  Attachments, Existing files only, Orphans, a Depth slider from 1 to 5, and
  Incoming, Outgoing and Neighbor links. It starts collapsed; **Open Local
  Graph** shows it, and its title bar opens the whole Vault Graph. Clicking a
  note opens it. The pane works with no Lumiere editor open, does nothing
  while collapsed, and typing prose does not redraw it.
- Markdown: local graph depth now starts at 1 and goes up to 5, as in
  Obsidian (`lumiere.markdown.graph.localDepth`, which was 2, up to 3). The
  Vault Graph panel's local mode uses the same range.
- Markdown: the graph reads like Obsidian's. Dots grow with their links,
  names sit under them and fade in as you zoom, edges are thin and have no
  arrows, and hovering a note dims everything but its neighbours. A local
  graph settles into one round neighbourhood around the open note instead
  of clumps, in the Local Graph pane and the Vault Graph panel alike.

## 0.1.59 (2026-12-15)

- Markdown: **Backlinks** and **Forward Links** are on by default now, as
  Obsidian's core plugins are, in Lumiere's side bar. Turn them off with
  `lumiere.markdown.plugins.backlinks.enabled` and
  `lumiere.markdown.plugins.outgoingLinks.enabled`.
- Markdown: **Backlinks** is one view that follows the note or PDF in front.
  With a PDF in front it lists every note that links to it (a Markdown link, an
  embed or a wikilink, page-only links included), each line naming the link's
  page and, when it quotes a passage, the passage, and clicking a line opens
  the note at the link. The status bar count follows the PDF tab too, and a
  window that only reads PDFs starts the view without opening a note. Unlinked
  mentions are not offered for a PDF. A Markdown link counts when a click on it
  opens that PDF.
- PDF: the notes that link to the PDF in front, page-only links included, are
  listed by Lumiere's **Backlinks** view in the side bar (on by default), each
  line naming the link's page and quoted passage; clicking one opens the note
  at the link. Its status bar count follows the PDF tab.
- PDF: **Copy Link for Notes** names the selected passage in its link,
  `[p. 3](/papers/a.pdf#page=3:~:text=…)`, so the PDF paints that passage as a
  backlink overlay where the note links to it, not just the page. A passage of
  up to about ten words is named whole; a longer one by its first and last five
  words (eight characters of Chinese or Japanese), each grown until the page
  resolves them to the selected text and not an earlier repeat of the same
  words. A selection across pages has one link per page, each with its own
  page's words. Only what must be is percent-encoded, so Chinese stays readable
  in the note. The directive now follows the page after one `#`, as the
  standard has it (`#page=3:~:text=…`); links written `#page=3#:~:text=…`
  before keep opening and painting, and the agent tools write the new form too.
- PDF: opening a link with a text directive lands on the passage. A click in
  a note, **PDF: Open Location…**, a Cmd/Ctrl-click in Markdown source and the
  agent bridge's `open_pdf_location` find the passage on the link's page with
  the resolver the overlays use, scroll to it with its first line near the top
  (as a box link does) and flash its lines; a passage that is not there opens
  the page alone. Both `#page=3:~:text=…` and `#page=3#:~:text=…` work.
  **PDF: Open Location…** also takes the text Copy Link for Notes copies, whose
  path starts at the vault root (`/papers/a.pdf`), and a `file://` link whose
  passage holds an encoded comma.
- Markdown: a link to a PDF written `paper.pdf#page=3:~:text=…` (what Copy Link
  for Notes now writes) opens the PDF, at its passage, as
  `#page=3#:~:text=…` does.

## 0.1.58 (2026-12-15)

- Markdown: the **Outline** view in Lumiere's side bar is now one view for
  both notes and PDFs. It shows the headings of the note in front, or the
  bookmarks of the PDF in front, with **Expand All**, **Follow Cursor** and the
  same keys as before. It replaces the two views Markdown Outline and PDF
  Outline. **Follow Cursor** stays on by default, and a note shown again after
  a PDF opens the path to its current heading.
- Markdown: a **Lumiere** icon in the activity bar opens a side bar of its own
  for Lumiere's views. **Outline** and **Tags** (and **Backlinks** and
  **Forward Links**, when you turn them on) move there from the Explorer, as
  Obsidian keeps its sidebars apart from the file explorer, and **PDF
  Bookmarks** from Lumiere PDF joins them. The container is
  always there and each view says what it waits for ("Open a note in Lumiere…",
  "Open a PDF…") instead of appearing and vanishing with the tab in front, so
  switching between a note, a PDF and code no longer changes the Explorer's
  sections. **View: Show Lumiere** opens it. A view you moved before keeps its
  place; **View: Move View** puts one in the Explorer, the secondary side bar or
  the panel, and **View: Reset View Locations** puts every view back.
- Markdown: the Outline no longer hides VS Code's own **Outline** in the
  Explorer while a note is open and brings it back afterwards.
- Markdown: the **Tags** view starts as Obsidian's does: a flat list, most
  used first. Turn on **Show Nested Tags** (or
  `lumiere.markdown.tags.viewNested`) to nest `a/b` under `a`. The title bar's
  sort item now cycles Obsidian's four orders, most used first, least used
  first, name A to Z and name Z to A (`lumiere.markdown.tags.viewSort` takes
  `frequency`, `frequencyReverse`, `name` and `nameReverse`).
- PDF: the PDF's outline and **PDF Bookmarks** live in Lumiere's own
  activity-bar container (**View: Show Lumiere**) instead of the Explorer, and
  are there whether or not a PDF is in front; with none open they say to open
  one. A PDF
  no longer hides VS Code's native **Outline** in the Explorer, and leaving a
  PDF no longer brings the Explorer up over the side bar you chose.
- PDF: The outline no longer reveals its rows while its side bar is hidden. A
  side bar closed in the middle of following the reading position, or of
  Expand All, is no longer opened again by the outline. Expand All does nothing
  while the outline is hidden.
- Markdown: When an Inspect view or the Vault Graph finishes, Lumiere reopens
  only the side bars and panel it measured as open. A part it could not measure
  stays closed, so one you had closed before the view opened does not come back
  open.

## 0.1.57 (2026-12-15)

- Markdown: When a save reaches its deadline before a panel's last edit is
  applied, the save goes on without that edit, the panel stops showing
  "Syncing…", and VS Code shows a status message that the note is not saved yet.
  The message clears when the edit lands.
- PDF: Every message the extension sends the viewer, and every one the viewer
  sends the extension, is checked once where it arrives, not only the load.
  A message that is not well-formed leaves the viewer's state as it was: the
  viewer reports it once per kind of message, and the extension logs the kind
  (never what it held) to the Lumiere output channel.
- Markdown: Explorer renames can update links before you open a note. Lumiere
  starts when VS Code finishes startup without searching the workspace for Markdown.
- Markdown: Excluded files now matches Obsidian's case-insensitive path prefixes
  and slash-delimited regular expressions. Globs still work in VS Code settings.
- PDF: Backlinks reuse an open Markdown vault's index and respect nested vaults.
  A PDF and the notes citing it must belong to the same vault.

## 0.1.56 (2026-12-13)

- Markdown: The git gutter's peek no longer shows a Stage button. It was
  always disabled, because no hunk-scoped stage exists, and the route behind
  it staged the whole file.
- Markdown: A Markdown tab warms up its vault only when the note's folder has
  a root marker (`.obsidian` by default). A note in a folder without one is
  indexed when a Lumiere panel opens it, not at startup, so the workspace
  folder is no longer scanned for it. Choose Vault for Graph lists such a
  vault once a Lumiere panel has opened it.
- Markdown: The editor settings in a vault's `app.json` (tabs, strict line
  breaks, right-to-left layout, folding of headings and indented blocks, and
  auto pair) now apply to that vault. A value set in VS Code still wins.
- PDF: A burst of file-watcher events for Markdown notes reads at most 40
  notes at a time, instead of one read per event, while the PDF backlink
  index is being built.
- Markdown: A change made outside the editor to a long note (an agent, a
  formatter, a git checkout) is applied in one pass. A rewrite of 4,000 tasks
  took about 3.3 s on the extension host and now takes a few milliseconds.
- Markdown: The sync log between a note's editor panels drops each revision
  once every panel has applied it, so a long editing session no longer keeps
  every discarded paste or rewrite in memory. Undo keeps grouping the newest
  500 steps.
- Markdown: Save no longer waits past its budget for an edit the host is still
  applying. A native save goes on without that edit; an explicit Save or Undo
  reports that the edit is not synced yet.
- PDF: Bookmarks saved from two windows at once are all kept. A save that
  finds the bookmark file changed by another window merges into it instead of
  overwriting it, and a copy of bookmarks carried to a rewritten PDF never
  replaces a file that another window has created there meanwhile.
- PDF: A bookmark whose id the file holds twice cannot be renamed or removed
  until the file is fixed by hand, since removing the first copy would bring the
  hidden second one up in its place.
- PDF: Export Annotated Copy never replaces an existing file, a symbolic link
  to one included, and never writes into a protected folder. Choose a new name
  for the copy.
- PDF: Backlinks from a note are not undone by a read of that note that began
  before the note was saved, changed or deleted.
- Markdown: Deleting notes no longer offers to delete a linked `.markdown`
  note (in any letter case), a file whose name another file in the vault
  shares, or a file that a click on the link would not open. A deletion whose
  files were not removed no longer replays its earlier attachment plan when the
  same files are deleted again. A link added while the question is open keeps
  its attachment, and a note whose links could not be read, or a vault past the
  file limit, offers nothing. A nested vault decides for the notes it owns.
- Markdown: The vault index tries a Markdown link's candidates in the same
  order a click does, so backlinks, renames and deletions name the file the
  link opens. A bare name finds the note's own folder's file before the
  vault root's, as a click always did; the index used to pick the vault root's.
- Markdown: Copy Link for Notes writes the note's path from its vault's folder,
  so a note in a nested vault copies a link that opens there.
- PDF: Copy Link for Notes writes the PDF's path from its vault's folder (the
  nearest `.obsidian` folder), so a PDF in a nested vault copies a link that
  opens in that vault's notes.
- PDF: Saving annotations into a PDF keeps the file's permissions. The new
  bytes are written through a symbolic link to its target, so the link stays,
  and a link to a missing file is refused instead of being replaced.
  A save into a link that leads into a protected folder is refused too.
- PDF: Restoring a PDF's earlier bytes on disk after a save reloads the open
  viewer, and a failed save no longer hides a later change to the same bytes.
- PDF: A load message missing a required part (its number, hash, settings or
  bytes) is refused: the open PDF, its settings and its navigation stay as they
  were, and the error is reported. A malformed optional part is dropped.
- PDF: Saving a large PDF hashes its new bytes once, in slices, so the save
  yields to VS Code while it hashes.
- Markdown: Settings describes 17 more settings that showed no description:
  the editor's default mode, readable line length, tabs and tab size, strict
  line breaks, right-to-left layout, reclaim and warm-up for Cursor; folding of
  headings and indented blocks; new link format, wikilinks and folder note;
  property display; the Vim caret; and auto pair for brackets and Markdown.
- Markdown: In VS Code, Lumiere no longer starts Cursor's background document
  warm-up (a folder watcher and a Git sweep) unless the warm-up setting is on,
  and switching tabs no longer lists a loose note's folder again each time.

## 0.1.55 (2026-12-09)

- Markdown: Backlinks and Forward Links, and the status bar's backlink count,
  show only beside a Lumiere note, as Tags does, and hide beside the text
  editor and other editors.
- PDF: With Markdown Outline turned off, leaving a PDF for a note brings back
  VS Code's Outline (which shows the note's headings in VS Code 1.142 and
  later) instead of leaving it hidden.

## 0.1.54 (2026-12-08)

- Markdown: A wikilink to a heading or block without its own text reads as
  Obsidian shows it: `[[Note#Heading]]` as Note > Heading, `[[Note#^id]]` as
  Note > ^id and `[[#A#B]]` as A > B, instead of showing the `#`.
- Markdown: The note VS Code brings forward when you close the tab in front of
  it (Ctrl+W) takes the keyboard focus, so typing and Vim keys reach it
  without a click first.

## 0.1.53 (2026-12-08)

- Markdown: A Mermaid diagram that has not drawn yet shows as a blank panel
  the size the diagram is expected to be, instead of its source text.
- Markdown: Markdown Outline no longer rearranges its rows after a click in
  it. The editor holding the clicked heading in place while images above it
  load counted as the reader scrolling, so the outline laid itself out again
  and closed the sections above, moving another heading under the pointer.
  Only a scroll after the reader's own wheel, pointer, touch or key input is
  followed now.
- Markdown: Expand All in Markdown Outline leaves the current heading in view
  instead of the end of the outline.

## 0.1.52 (2026-12-08)

- Markdown: picking a block without an ID after `[[Note#^` in a note saved
  with Windows (CRLF) line breaks gives the block its ID at the end of the
  block. Before, the ID landed one character further along for every line
  above the block (inside the text), or, for a block of the note being edited,
  no link was inserted and Lumiere said the block had changed.
- Markdown: a note saved with Windows (CRLF) line breaks now has its footnotes
  in the vault index, as the same note with LF line breaks does. Before, the
  vault found no footnote definitions or references in it. Its tables now
  count as tables, and a block ID's text no longer ends in the line's carriage
  return. Cached notes are indexed again once.
- Markdown: Opening a note loads fewer scripts. Notes without frontmatter
  defer the Properties sheet, and the Bases viewer loads with the first base
  embed. Typing in LF notes copies less text, and a hidden Tags view waits
  until it is shown to look up the vault.
- Markdown: Typing in large notes is faster, especially around footnotes,
  embedded images and long foldable sections.
- Markdown: in a large vault, typing in a note no longer makes the vault do
  work again for views that show nothing new. With **Unlinked mentions**
  expanded in Backlinks, each typing pause read and parsed every note of the
  vault (about 3 to 4 seconds in a 10,000-note vault); now it reads only the
  notes that changed. The Vault Graph, the Tags view, the known-notes list
  that dims missing links as you type, and the Quick Switcher's list no
  longer rebuild after a pause that changed no file, link, alias, tag or
  property.
- Markdown: renaming a folder or a note that many links point to plans its
  link updates faster, in a large vault (a 1,000-note folder planned in about
  10 ms instead of 230 ms) and for a note with thousands of links (about 1 ms
  instead of 60 ms).
- Markdown: `[[^^` block suggestions keep the blocks they read once per vault,
  not once per open editor, so several editors on one vault no longer hold the
  whole vault's blocks several times over.
- Markdown: The editor loads one copy of the Lezer parser runtime instead of
  two, about 27 KB less code in the editor bundle (minified, before
  compression).
- Markdown: **Add property** and **Add alias** on a note whose properties are
  not valid YAML now show an error message ("Fix the properties source before
  adding a field." or "... an alias.", in Chinese 请先修正属性源码，再添加字段 /
  别名), also in Source mode and with the Properties sheet hidden. Before, they
  did nothing and only wrote a line to the log.
- Markdown: typing is lighter in long notes. An edit below the Properties no
  longer parses their YAML again for the note's `cssclasses` (about 1.3 ms for a
  35-line header, each keystroke). Renumbering a long ordered list after a
  paste reads the list once, not once per pasted line (a 5,000-item list with 201
  pasted lines: 391 ms before, 20 ms now). Clicking a task checkbox no longer
  copies the whole note. Moving the selection or scrolling no longer rewrites
  the sync status each time.
- Markdown: the list, blockquote, code block, checklist and Insert Callout
  commands, and Follow Link, no longer parse the whole note again on every run:
  they use the parse the editor already holds, or parse once and share it
  (a 20,000-line note takes about 230 ms to parse).
- Markdown: a rendered block whose processing fails (a diagram or embed that
  throws) now releases what it had started, and one failing cleanup no longer
  stops the others from running.
- Markdown extensions can read the bridge envelope. Copy and Send IDE Context
  retry a stale selection once and preserve the clipboard if the selection
  disappears. Send stops if the plugin shuts down during capture, agent
  discovery or target selection.
- PDF stops a pending Send IDE Context if the plugin stops during agent discovery.
- Markdown rendered Git diffs group edits over 250 ms. An edit during a
  refresh triggers an immediate reread and only the current diff is shown.
  Git blame cancels obsolete requests and reuses commit messages.
- PDF: Merge overlapping annotation edits across panes and windows, including
  highlights restored with Undo. Panes watching a local annotation file show
  the merged changes. A queued save keeps highlights from a failed write,
  and deleting a highlight as the PDF opens removes it from the annotation
  file. Saving recovers after an interrupted writer.
- PDF: Closed editors release annotation listeners. Outline and text reads can
  recover after a temporary failure, and backlinks follow workspace folder additions
  and removals. File exclusions apply to newly indexed notes. Backlinks from
  already indexed notes stay current on save, file change and deletion.
- PDF: Large-file hashing yields to other extension work. Expand All and the
  outline picker do less work, as do annotation lists and multi-line quotes.
- PDF: Protected-folder checks recognize aliases of directories listed
  relative to the workspace folder. Annotation saves during a reload of
  different bytes go to the original PDF's sidecar, and oversized sidecar
  saves report an error.
- PDF: Region snapshots follow page rotation. Selecting unreadable text clears
  the previous region from agent handoffs.
- Markdown: In Restricted Mode, notes ask before opening editor application links and refuse editor file targets outside the workspace and remote workspace targets. Responsive images keep local candidates when remote media are filtered.
- Markdown: Rendered diffs resolve internal note links from the clicked side. External links use the editor’s native webview opener.
- Markdown: New Mermaid Allow choices in trusted workspaces persist per folder or standalone note. An existing global Allow still applies everywhere. Restricted Mode keeps the global choice.
- Markdown: A render tree can expand up to 256 note and base embeds. Images and other attachments use no slots.
- Markdown links such as `[[daily/2024.01.05]]` find a nested note with a dotted
  name when the existing file and folder-note lookups find no match.
- Markdown keeps wikilinks on rename when the new name fits. A name with `#`,
  `|`, `]]` or a trailing `]` gets a Markdown destination that reaches the
  renamed file. PDF page and height parameters survive the rewrite.
- Markdown recognizes `.MD` and `.markdown` notes in Quick Switcher, link
  suggestions, Unlinked mentions and the template picker. Quick Switcher and
  suggestions show the long extension so sibling notes can be distinguished.
  Quick Switcher matches pasted note paths and offers Create for a distinct path.
- Markdown skips unreadable notes in vault-wide block searches and Backlinks'
  Unlinked mentions. Backlinks follows the latest note during overlapping refreshes.
- Markdown's graph uses the vault listing's partial state, including when the
  walk ends with folders still unvisited.
- Deleting a file with a case-variant sibling preserves case-insensitive links
  to the surviving file.

## 0.1.51 (2026-12-07)

- Marketplace: Lumiere is now listed under Programming Languages and AI as
  well as Visualization and Other, and is found by searching "editor" or
  "wysiwyg".
- Markdown: **Copy Link for Agents** and **Copy Link for Notes** now work in a
  Mermaid diagram's full-screen Inspect view, as on the diagram in the note,
  from its right-click menu and the command palette. Text selected in the view
  links that label's source in the fence (the whole diagram when the selection
  spans several nodes), and with nothing selected they link the whole diagram.
  Before, the view's menu offered neither, and the palette commands copied
  whatever the note behind it had selected, or nothing.
  It works for a diagram in a callout too; a diagram of an embedded note
  offers neither command, since it is not a fence of the note.
- Markdown: the Explorer view called Outgoing Links is now called Forward
  Links, to pair with Backlinks, in its title, its empty-state message and its
  setting descriptions (in Chinese, 正向链接 beside 反向链接). Command, view and
  setting IDs are unchanged, so existing settings and keybindings keep working.
- Markdown: a Markdown file restored as the active tab in VS Code's own text
  editor (for example a README, with Markdown opened as text) no longer makes
  Lumiere index the workspace as a vault while VS Code is starting. The vault
  is prepared a few seconds later, or at once when a Lumiere editor opens, so
  it is still warm when you switch the tab to Lumiere. Switching within those
  seconds can wait a little longer for the vault's settings.
- Markdown: turning Obsidian compatibility on while a Lumiere editor is open
  now applies the vault's `.obsidian` settings to that editor.
- Markdown: a note whose first line is `---` but has no closing `---` or
  `...` line no longer looks blank in Live Preview. The opener was taken for
  YAML up to the end of the note, so Properties hid the whole note behind an
  empty sheet. It is now an ordinary rule, and the note shows as written;
  typing the closing line turns the top into Properties at once, and
  deleting it turns it back.
- Markdown: a `---` closer followed by a no-break space now closes the
  properties header everywhere, as the editor always read it, so such a note
  neither goes blank nor locks the caret; notes that open with an unclosed
  `---`, or close their header that way, get their headings, links and
  properties in the vault index once Lumiere has indexed the vault again.
- Markdown: Toggle Marp keeps the closing fence on its own line, including in
  an empty header, and preserves aliases and tags in ordinary `...` headers.
- Markdown: a lone carriage return after the closing fence ends Properties and
  leaves the following Markdown editable.
- Markdown: a Marp deck with a no-break space after its `...` fence and a
  later slide separator opens in the text editor and toggles off in place.
  The vault keeps aliases and tags when a lone carriage return or Unicode
  line or paragraph separator borders the closing fence. Typing below
  Properties stays responsive with large values in keys such as `---description`.
- Markdown: the extension host no longer bundles CodeMirror's view and
  language packages, which only the editor needs. Every window loaded them at
  activation through one stray import; the production host bundle is 16%
  smaller, 1,052,820 to 886,556 bytes. The build now fails if they come back.
- Markdown: a long note no longer redraws every rendered block each time the
  Git change bars refresh a moment after you stop typing. The same holds for
  the change peek, the current-line authorship, a link's target flash and
  source markers, which never change what Live Preview draws.
- Markdown: removed the Explorer's **Vault Search** view and its **Search
  Vault…** and **Clear Search Results** commands. VS Code's Find in Files
  searches the workspace, and the Tags view lists a tag's notes; `query` blocks
  still run Obsidian's search syntax inside a note.
- Markdown: **Find Tag…**, on the Tags view's title bar and in the palette,
  finds a tag by typing part of it, then lists the notes that use it.
- Markdown: show a raw HTML image whose `src` is a path, such as a README's
  `<p align="center"><img src="figures/a.png"></p>`, from the note's folder as
  a Markdown image is, instead of a broken image. A raw `<video>`, `<audio>`
  or `<source>` path, and a `<video>` `poster`, load from the note's
  folder too, keeping the element's own controls.
- Markdown: an image's zoom, Fit and Inspect buttons look like a Mermaid
  diagram's, with Inspect named.

## 0.1.50 (2026-12-05)

- Markdown: a Mermaid diagram or an image in Live Preview can be zoomed in
  place, from 25 % to 400 %, with `−`, the zoom (click it to go back), `+`
  and Fit beside Inspect, or with Ctrl or Cmd and the wheel (or a trackpad
  pinch); a plain wheel still scrolls the note. The zoom lasts until the
  note closes, stays across scrolling and theme changes, and is never
  written to the file. The new `lumiere.markdown.diagrams.zoom` setting
  (25-400, default 100) is the zoom diagrams start at and applies at once;
  images start at 100 %.
- PDF: **Keep mine** on a Save-into-PDF conflict still writes the annotated
  file after the automatic disk-change reload would have started. The
  Reload / Keep mine dialog holds that reload until you choose, and a
  confirmed overwrite is no longer dropped in silence if a reload has
  already begun. If Keep mine cannot write, **Retry** keeps the annotated
  bytes and asks again if the file has changed since that attempt. Save into This
  PDF on a PDF that is not open says so instead of holding reloads. After a
  save, the viewer no longer ends up showing another program's version of
  the file that your save had just replaced, and a failed save into the PDF
  is reported even when the file changed while the confirm was open.
  Save confirmation applies only to the PDF you saw when it opened.
  Oversized annotated exports now report the size limit and leave reloads working.
- Markdown: render standalone Markdown links in Text and List properties as
  clickable links while keeping raw link syntax editable and copyable.
- Markdown: the note menu's **Copy link to this** is now titled **Copy Link
  for Agents**, to tell it from the new Copy Link for Notes. Its command id
  and its `copyLinkForAgent.target` setting are unchanged, so keybindings and
  settings keep working.
- PDF: the viewer's **Copy link to this** is now titled **Copy Link for
  Agents**, with the same unchanged command id and setting.
- PDF: new **Copy Link for Notes** in the viewer's right-click menu, under
  Copy Link for Agents. It copies the selected text quoted with `>`, then a
  Markdown link a note can follow (`[p. 4](/papers/attention.pdf#page=4)`,
  one per selected page), or just the reading page's link when nothing is
  selected. It only copies, and needs the PDF to be inside a workspace
  folder.
- Markdown: new **Copy Link for Notes** in the note's right-click menu, under
  Copy Link for Agents: the selected lines quoted with `>`, a blank line, then
  a Markdown link that reopens them, `[Note, lines 12-18](/notes/Note.md#L12-L18)`.
  It only copies, also shows with the agent bridge plugin off, and needs the
  note inside a workspace folder.
- Markdown: allowing Mermaid HTML labels for a vault now displays `$$...$$`
  math in diagrams with KaTeX support. Bare comparisons such as `"$$a < b$$"`
  work in quoted flowchart labels.
- Markdown: diagrams with label math offer the existing Allow button under the
  diagram while HTML labels are disabled.
- Markdown: while a diagram or image is open in its Inspect dialog, or the
  Vault Graph is open, VS Code's primary side bar, secondary side bar and
  panel are closed, so the view has the window's width and height. When the
  view closes, by any route, the parts that were open come back and the
  editor keeps the focus. Which parts were open is read from how the view's
  size changes, since VS Code does not say; two views open at once share one
  record. A note in a separate window cannot be measured: the main window's
  parts close and stay closed there. There is no setting.
- PDF: the side panel now ends in a strip with the status bar's controls
  (history back and forward, find, View, page colours, the page, previous and
  next page, the zoom, zoom out and in), so a PDF moved into a window of its
  own, which has no status bar, can be worked from the panel. Each does what
  its status bar entry does for that PDF, even while another PDF is active.
  It is shown while the panel is open, unless `lumiere.pdf.toolbar.mode` is
  `none`.
- Markdown: a `<` or `>` typed inside a double-quoted Mermaid label now shows
  as typed, in flowcharts, sequence, class, state, ER and most other
  diagrams. Before, `"sigma(<h_t, k_t>/sqrt(d))"` lost the `<h_t, k_t>` (it
  was taken for an HTML tag) and, until Allow, `"k >= 1"` read `k = 1`. HTML
  tags such as `<br/>`, `<b>` and `<a href='...'>` still work, and the note
  itself is not changed.
- Markdown: on a Mac, Look Up in a note's right-click menu now opens the
  Dictionary app in a Remote SSH or dev container window too. Before, it
  showed in the menu and did nothing there.
- PDF: on a Mac, macOS Look Up (the hard press on a word, and Look Up in the
  right-click menu) is now switched on in a Remote SSH or dev container
  window too. Before, the extension turned it off there.
- Markdown: repeated chat links to lines in an open note return to Lumiere
  at the requested line when in-place text-editor reclaim is enabled.
- Markdown: the selection and the cursor blend together as in Obsidian.
  The selection fills each row's whole line height, with square corners
  and no gap between lines (a heading's space above it stays untinted),
  and the cursor is as tall as the character, centred in its row, so it
  sits inside the selection instead of poking out above and below. The
  same holds for Vim's block cursor; in Vim's visual mode the selection
  now runs on under the block. Setting `lumiere.markdown.vim.caretStyle`
  to `vscodevim` keeps VS Code's full-height cursors.
- Markdown: the selection and the cursor take VS Code's own colours. Over
  plain text the selection is your theme's `editor.selectionBackground`
  (and `editor.inactiveSelectionBackground` when the editor is not
  focused), as in VS Code's editor; over a code block, inline code or a
  highlight it tints that background (lighter on dark themes, darker on
  light ones) and the text stays readable. Vim's block cursor is the
  theme's cursor colour instead of the button accent. High-contrast themes
  keep the outline-friendly accent tint.
- Markdown: switching `lumiere.markdown.vim.caretStyle` while Vim is on now
  redraws the cursor and the selection at once, instead of after the next
  keypress, and a cursor colour one style sets (`codemirror`) no longer
  stays after switching to another, or when Vim leaves normal mode for insert.

## 0.1.49 (2026-12-04)

- Markdown: in Vim's visual mode, with the cursor on the start of a list
  item, that item's bullet is tinted with the rest of the selection. Before,
  it was the one bullet left out. The same holds for a task checkbox, inline
  math, an image or an embed that the cursor sits on, and for a table when
  the selection covers all of it.

## 0.1.48 (2026-12-04)

- Markdown: splitting a note just after Cursor Chat or Edit opens its text
  tab no longer closes your split when the handoff ends. If two text tabs
  open during the same step, Lumiere leaves both open.
- Markdown: leaving Cursor Edit for another column keeps the keyboard in
  that column while Lumiere closes the Edit tab.
- Markdown: when Cursor Edit retries in a text tab you already had open,
  Edit stays active there even if the first attempt opened a temporary tab.
- PDF: when reading sideways, dragging a selection onto a word at the edge
  stops at that word instead of jumping to the last line of the page.
- PDF: pressing Escape to clear a selection stops the page from scrolling
  or turning, even while the mouse button is still down.
- PDF: after a selection drag turns a page, brushing the opposite edge
  no longer turns it straight back. Hold that edge for 450 ms to turn.
- PDF: holding a selection at the edge of a page whose text cannot be
  read no longer makes the viewer try to load its text on every frame.
- Markdown: right-click the Properties heading or drag a row by its type
  icon as soon as a note opens. Neither action needs a collapse and expand
  first.
- Markdown: collapsing or expanding Properties in one panel updates the
  scroll height in another panel of the same note, even when you have
  scrolled past Properties there.
- Markdown: a label selected in a rendered Mermaid diagram lets go when the
  caret moves. Before, moving the caret with the arrow keys did nothing while
  a label was selected, and a Vim motion moved it but left the label
  highlighted too, so the note showed two selections at once.
- Markdown: after you clear a Mermaid label selection, right-clicking blank
  space in the diagram no longer offers Copy link to this.

## 0.1.47 (2026-12-03)

- PDF: a text selection runs on past the screen. Holding a selection drag
  at the viewer's top or bottom edge (left or right when pages run
  sideways) scrolls the view, faster the closer to the edge, at the same
  speed on any display, and the selection follows, over as many pages as
  you hold it. In page-by-page scrolling the page scrolls to its end and
  then turns after a short hold, and keeps turning while held; going back
  lands at the end of the previous page. Held past a page's text, in a
  margin or below a page shorter than the window, the selection runs to
  the end of that page's text (the start, at the top edge). A drag that
  starts on text at the edge selects as before: it scrolls only once the
  pointer has been away from the edge, or past it. Before, a drag that
  began on text never moved the view. The scroll stops when the button is
  released, the tool changes, or the window loses focus. VS Code reports
  nothing once the pointer is outside the window, so a button released
  there is not seen: the scroll goes on until the pointer comes back, or
  the document ends.
- Markdown: Ctrl/Cmd+C on text you select in a rendered Mermaid diagram puts
  that text on the clipboard. When the note held an older selection, the key
  copied that one instead and cleared the diagram's. Ctrl/Cmd+X with a label
  selected now only copies it, where it removed the older selection.
- PDF: after a view command from the palette or a status bar entry, the
  arrow keys reach the PDF again on a busy machine too. The viewer took the
  keyboard before VS Code had finished focusing it, and VS Code then pulled
  it back out of reach until a click.
- Markdown: opening a note no longer draws every block again. The host's
  answers about property types and whether the Properties block is
  collapsed redrew all blocks, twice, on every open, even when they matched
  what the editor already held and even in a note without properties. An
  answer that matches is now ignored, and one that differs (a vault with
  property types, a block stored collapsed) changes only the Properties
  block; a block stored collapsed is drawn collapsed from the start.
  Collapsing or expanding the Properties block, or a change of the vault's
  property types, no longer draws every block again either.
- Markdown: in Cursor, the end of an Edit is now judged on the text tab that
  Edit opened, not on any text tab of the same note. A text tab of the note
  you have open in another column no longer keeps the Edit mirror and the
  **Return to Lumiere** control alive after the Edit's own tab closes, and
  moving to that tab counts as leaving the Edit. When Cursor runs the Edit
  in a text tab you already had, the control stays while you are in that tab
  and goes when you leave or close it; that tab is never closed.
- Markdown: **Copy link to this** works on text selected in a rendered
  Mermaid diagram, including from the command palette. It links the
  label's line in the diagram's source and quotes the label as written
  there. A selection across several nodes, or a label written more than
  once, links the whole diagram. **Insert Template**, Insert current
  date/time and **Go to Line** keep the editor's real selection and caret,
  and do not write into or read a projected Mermaid label or fence. A
  Mermaid fence inside a blockquote or list item maps a later-line label
  to its source, not only the first line of the fence.

## 0.1.46 (2026-12-03)

- PDF: after **Go to Page**, a view command from the palette, or a title or
  status bar button, the arrow keys again turn pages every time. VS Code
  could drop the keyboard on its way back to the PDF on a busy machine, and
  the keys did nothing until a click on the page.
- Markdown: in Cursor, dismissing Chat or Edit closes only the text tab that
  handoff opened. It no longer closes, or asks to save, another text tab of
  the same note, such as an Open as Text tab with unsaved changes in another
  column, and it follows the tab when columns renumber. A text tab you
  already had that Cursor reuses is left open.

## 0.1.45 (2026-12-02)

- Markdown: the caret fills the line height again, as VS Code's own caret
  does. Since 0.1.44 the block, line and Vim carets stopped short of the
  line, at the height of the selection tint; the tint still hugs the
  characters.
- Markdown: leftover Mermaid Inspect, Copy and Edit chrome no longer stays
  visible after a typographic selection starts in surrounding Live Preview
  text. Clicking the diagram again can select it and show the toolbar.

## 0.1.44 (2026-12-01)

- Markdown: **Keep Marp Deck in Lumiere** no longer leaves a leftover text
  editor tab beside the Lumiere view after it succeeds for a deck already
  in the text editor.
- Markdown: **Keep Marp Deck in Lumiere** remembers an on-disk `*.markdown`
  deck that is already in the text editor when **Marp: Open** is
  `textEditor`, and later opens of that file stay in Lumiere.
- Markdown: the link index, hover preview, note embeds, and unresolved
  styling treat a wikilink as a vault path or alias. `[[Meeting: notes]]`
  is no longer dropped from backlinks and can be previewed or embedded,
  and unresolved styling for `[[A%2B]]` and `[[Note%20one]]` matches where
  Follow Link goes. Markdown and autolink destinations keep scheme and
  percent-decode rules (for example `[app](<Meeting: notes>)`).
- Markdown: a Mermaid flowchart node labeled with a hostname such as
  `mirrors.tencent.com` shows the full label on one line. It no longer
  wraps mid-word to `mirrors.tencent.c` or clips the last letters when
  HTML labels are on.
- Markdown: a Live Preview selection closes typographic leading against a
  following still-rendered table, display-math, or HTML widget, instead of
  leaving a disconnected pill on the empty line between them.
- Markdown: **Keep Marp Deck in Lumiere** works when **Marp: Open** is
  `textEditor`. The command now remembers a deck that is in VS Code's text
  editor and reopens it in Lumiere, and later opens of that file stay in
  Lumiere.
- Markdown: a Live Preview selection hugs the characters instead of filling
  the line-height box, and a selection that crosses a nested list is one
  rounded outline rather than separate pills. The tint still starts at the
  list marker, same-indent lists still join, and a heading's space above
  the title stays untinted.
- Markdown: Follow Link no longer treats `[[Meeting: notes]]` as an
  application scheme or percent-decodes `[[100% done]]`. A wikilink is a
  vault path or alias. Markdown and autolink destinations keep the current
  scheme and decode behaviour.

## 0.1.43 (2026-11-29)

- Markdown: a note opened from Git history (Timeline, Source Control, a
  `git:` link) shows its images again. Its vault was looked up from the
  `git:` link, which VS Code places in no workspace folder, so a link from
  the vault root such as `/assets/chart.png` was "not found". The note now
  uses its file's vault, and images show as they were at that commit. An
  image since moved or deleted is still "not found".

## 0.1.42 (2026-11-28)

- Markdown: selecting a Mermaid label that wraps over several lines no
  longer shows darker stripes between the lines. The selection inside a
  diagram uses a solid tint, so the overlapping line highlights do not
  stack.

## 0.1.41 (2026-11-28)

- Markdown: selecting text just below a Mermaid diagram no longer reveals
  the diagram's source the first time. In a note shorter than the pane,
  CodeMirror kept the height the diagram held while it rendered, so the
  first press below it landed inside the diagram.
- Markdown: in VS Code and Cursor, **Toggle Live Preview/Source Mode** and
  the mode on the status bar open the note in VS Code's text editor, as
  **Toggle Text Editor** (Ctrl/Cmd+E) does. A note already in Lumiere's
  Source mode (the default mode setting) goes back to Live Preview.

## 0.1.40 (2026-11-27)

- Markdown: a note opens calmly. The Properties sheet's rows (names and
  values, in the sheet's own layout, muted) are on screen from the first
  frame, not a lone "Properties" label over a blank block, and the text
  below does not move when the sheet replaces them, also for long values,
  lists and links. The first-paint snapshot fades into the editor instead
  of cutting to it. Without a snapshot (a restored view, a search match,
  Source mode) the width of the line numbers, change bars and fold markers
  is kept from the first frame, so the text no longer shifts right when
  they arrive; callouts, tables, math, Mermaid and embeds hold their
  place instead of showing raw Markdown; and what loads late comes in once
  over 100 ms, from partly visible, only while the note opens (never when
  scrolling; not at all with reduced motion). No bar the height of the
  properties stands at the top of the note, and the line numbers below the
  sheet no longer shift by a pixel or two when it mounts. A note whose
  Properties are stored collapsed opens with the heading alone, in the
  first-paint snapshot too, so its text does not jump up when the editor
  takes over. Nothing waits for any of this: opening is as fast as before.
- Markdown: typing a Markdown link's destination (`[text](`, `![alt](`) lists
  notes and files as `[[` does, `[text](progress.md#` lists that file's
  headings and `[text](progress.md#^` its blocks, and `[text](#` this note's
  headings, in the Lumiere editor and in VS Code's text editor. The file is
  the one the link opens, so with a `progress.md` in every project folder the
  headings are those of the one beside the note. A heading is written
  percent-encoded as a converted `[[Note#Heading]]` is, and `)` finishes the
  link (an existing one is reused). Nothing opens for `https:` or `mailto:`
  links, or, in the Lumiere editor, in code.
- Markdown: a note still shows in the `[[` list after its extension is typed
  (`[[progress.md`), where it used to vanish at the `.`.
- Markdown: text selected in a table cell has the same colour and shape as
  text selected anywhere else in the note: the accent tint with rounded
  corners, not the system's saturated blue box. The same goes for text
  selected in a Properties field, the inline title and the footnote popover
  (Insert Footnote).
- Markdown: double-clicking a word in a heading that has inline code,
  emphasis, strikethrough or a highlight in it selects that word, and
  Shift-click extends the selection to the point clicked. Both took the position from CodeMirror's
  `posAtCoords`, which answered the heading's last hidden mark (the closing
  backtick of an inline code span, say) for every point on the line, so a
  double click on the first word of a heading ending in a code span selected
  around that span. A plain click already used the browser's caret and was
  right.

## 0.1.39 (2026-11-26)

- Markdown: Lumiere is the default editor for `*.md` and `*.markdown`, so
  notes open in it with nothing to set up. `"workbench.editorAssociations":
  { "*.md": "default" }` keeps VS Code's text editor and is no longer taken
  over. The first time Lumiere starts in a workspace, notes already open as
  text (a Codespace's first file, opened before Lumiere started) move into it
  in place; a dirty note, a diff or one opened as text on purpose stays.
- Markdown: the status bar shows the active note's mode (`Live Preview` or
  `Source`; a click switches it), a Vim switch, and a gear that opens Quick
  Settings…: the common switches with their state, then Change Setting…,
  Manage Plugins and Open Settings.
- Markdown: the diagram and image inspector keeps the drawing centred after
  zooming in or out, instead of jumping it to the top left, and still lets
  you scroll to every edge of a drawing larger than the window. Over a
  diagram's labels the pointer is a text cursor, since dragging there
  selects the text.
- A new icon: a typeset capital L made of light, with a spark where the
  beam turns, for notes that render as you write them. `media/icon.svg` is
  its source; `media/icon.png` is drawn from it at 256 pixels.
- Markdown: consecutive footnote references (`[^30][^31]`) read "30,31"
  instead of running together as "3031", in Live Preview and in tables and
  callouts.
- Markdown: Vim's block cursor in a wrapped table cell (or any line whose
  glyphs are as tall as a row, as with CJK fallback fonts) covers one row
  again, not the whole cell.
- Markdown: the selection's corners are square where the cursor meets it,
  as in VS Code, so the cursor sits flush against the tint; the far side
  stays rounded. In Vim's visual mode the tint now meets the block cursor
  with no gap.

## 0.1.38 (2026-11-26)

- Markdown: back and forward arrows on the status bar, as the PDF viewer
  has, while a note is the active tab. They replay jumps within the note
  (headings, footnotes, the outline) and do nothing where there is no jump;
  the title-bar arrows still appear once there is one.
- Markdown: only the Inspect button (⤢ on an image) and Space on a selected
  image open a diagram or image in the larger view; a double-click no longer
  does.

## 0.1.37 (2026-11-26)

- Markdown: the selection has rounded corners, and a selection over several
  lines rounds only its outline. On a list line it starts at the bullet or
  number, not in the indentation in front of it, and Vim's block cursor is
  as tall as the selected row beside it (it was shorter on lines with
  inline code).
- Markdown: User Journey section titles and Event Modeling boxes show their
  labels before Allow; they were blank because the sanitizer dropped
  `<foreignObject>`.
- Markdown: treeView diagrams take the editor's text and line colors, so their
  file names are readable on a dark theme.

## 0.1.36 (2026-11-26)

- PDF agent bridge on Windows: when a folder is added to or removed from the
  window while an agent is reading the bridge's discovery file, the update
  is retried instead of lost, so the agent still finds this window.

## 0.1.35 (2026-11-25)

- Lumiere installs on VS Code 1.101 and later (it required 1.128), so
  editors built on an older VS Code, such as CodeBuddy (1.106), can run it.
  1.101 is the first release with the MCP server API the PDF agent bridge
  registers through.

## 0.1.34 (2026-11-25)

- Markdown: the `sources` property is typed like any other, as in Obsidian,
  so a list of wikilinks there (`- "[[notes/Paper|Paper]]"`) shows as links
  that open, not as YAML text. A list of maps shows as Unknown (JSON), like
  any other property's.
- Copy Link for Agent quotes a note path that has a space,
  `@"/notes/AI 活动/a.md"#20-24`, as Claude Code reads an @-mention (an
  unquoted one ends at the first space); other paths are unchanged.

## 0.1.33 (2026-11-25)

- Markdown: a table fits the note's width and its cells wrap, instead of
  each cell running on one line. Short columns keep their full width; a
  long column narrows to about 12 characters at most before the table
  scrolls sideways. A column whose border you drag keeps that width.

## 0.1.32 (2026-11-25)

- Lumiere follows VS Code's display language. Simplified Chinese (zh-cn)
  is the first translation, of all of Lumiere's own text: commands, settings
  and views, the Markdown editor (menus, properties, tables, embeds, find,
  outline, backlinks, search, graph, Git views) and the PDF viewer (toolbar,
  side panel, notes, prompts and messages). Text written into notes and
  what agents read stay English.
- Copy Link for Agent names a note outside the workspace by its plain path
  even when the path has spaces, `@/notes/AI 活动/a.md#20-24`, instead of a
  percent-encoded `file:///` URI.

## 0.1.31 (2026-11-25)

- Markdown: in Vim's visual mode the block cursor holds still, and the
  selection leaves the cursor's character to it, so moving back to where the
  selection started shows only the cursor.
- Markdown: the selection hugs what is selected: no tint in the gap above a
  heading, and a narrow table is tinted over the table only, not the editor's
  full width.
- Markdown: with line numbers off, the text sits as far from the left edge
  as from the right.
- PDF: the side panel's Annotations list shows when each mark was made, and
  `list_pdf_annotations` returns it as `created`.

## 0.1.30 (2026-11-25)

- PDF: **Toggle Side Panel** is in the viewer's right-click menu, so the
  side panel (thumbnails, outline, bookmarks, annotations) is a right-click
  away in a floating window too.
- PDF: a bookmark made right after jumping to an outline entry is titled
  after that entry, not its parent, and Follow Cursor selects it.
- PDF agent bridge: four read-only tools read a PDF's text with Lumiere's own
  PDFium, so the PDF need not be open: `get_pdf_page_text`, `find_in_pdf`,
  `locate_pdf_quote` and `list_pdf_annotations` (#864).
- PDF: the viewer's engine is EmbedPDF 3.3.0.
- Markdown: a trackpad pinch in the Mermaid inspector zooms in proportion
  to the fingers' movement instead of 15 % per event; a mouse wheel notch
  still zooms by 15 %.
- Markdown: an embedded tweet loads once while a note opens, also on a slow
  machine.

## 0.1.29 (2026-11-24)

- Markdown: in a zoomed-in Mermaid inspector, a drag that starts on a label
  selects its text; a drag on empty space still pans the diagram.
- Markdown: the Mermaid and image inspectors pass VS Code's own shortcuts
  (Ctrl+Alt+B and the rest) to the workbench; they keep only their zoom keys
  and Escape.

## 0.1.28 (2026-11-24)

- Markdown: Clear File Properties no longer turns a `---` block that opens
  the note's text into its properties (#904).
- Markdown: a drag that starts on a wrapped line with hidden markers (a
  heading with inline code) selects from where it started, not from a point
  on the line's other row.
- Copy Link for Agent and the PDF bridge name a local note outside the
  workspace folder by its plain absolute path (`@/notes/赠礼.md#3`) instead
  of a percent-encoded `file:` URI, so agents read Chinese file names as they
  are. A path with spaces, `#` or `%` keeps the URI.

## 0.1.27 (2026-11-24)

- Markdown: text in a Mermaid diagram's labels can be selected and copied
  again once the vault's diagrams are trusted (Allow), when labels are drawn
  as HTML.
- Markdown: without readable line length, the note runs to the pane's right
  edge; the 32 px right margin left an unused strip before the scrollbar.

## 0.1.26 (2026-11-24)

- Markdown: a list, quote, code-block or checklist command refuses when any
  caret or selection end in a table is involved, so a secondary caret in a
  table row no longer changes the table. Those commands and Insert Callout
  also refuse at the end of a table's last row, and the list, quote,
  code-block and checklist commands refuse a selection that runs across a
  table (#829).
- Markdown: removing a note's last property keeps the note's own `---` block
  as text instead of reading it as the properties (#904).
- Markdown: in a read-only editor, the Properties sheet's edits, Enter and
  Shift+Enter list continuation, and the image size keys and Backspace or
  Delete on a selected image no longer change the note (#826).
- Markdown: the rendered diff parses each side's reference definitions once,
  not once per block, with byte-identical output (#871).
- Lumiere PDF: the agent bridge refuses a file argument that names a network
  share (a UNC path or `//host`) before any file-system call, and a folder
  named `..x` under the workspace now matches its window (#919, #921).
- Core: `min()` and `max()` on object or boolean schemas throw where the
  schema is written, instead of rejecting every value (#911). A default that
  is not plain data is refused where it is written (#927). `provide()` refuses
  an undefined value and a name the context answers itself with the new
  `InvalidService` error code (#927).
- Lumiere PDF: Save Annotations into This PDF copies the PDF's bookmarks to
  the new bytes, so the side panel keeps them; the bookmark file for the old
  bytes stays (#884).
- Lumiere PDF: a save into the PDF that meets a reload reports that it did not
  write, instead of leaving the viewer waiting for a result (#896).
- Lumiere PDF: a malformed bookmark entry or a repeated id in a bookmark file
  is kept as written when another bookmark changes, instead of being dropped;
  a bookmark that would not read back is refused (#901).
- Lumiere PDF: a viewer that cannot read a PDF's annotation file leaves it
  alone and says so, and its later saves do not overwrite it (#906).
- Markdown: a vault search no longer ends at a note that is too slow to
  evaluate; that note is skipped and named in the query block's status, and
  the other notes are still searched (#900).
- Markdown: a note written while the vault is first listed is indexed, not
  missed (#898).
- Markdown: a base view shows a nested frontmatter object as its JSON text,
  not `[object Object]` (#926).
- Lumiere PDF: the agent bridge runs only in a trusted folder; in an untrusted
  one, Copy MCP Setup says so and nothing is served until the folder is trusted
  (#920).
- Markdown: a link dropped on a find box or another text field is inserted as
  its text, not claimed by the attachment drop; a file drop is still claimed
  (#902).
- Markdown: a vault search stops at 1000 matching notes and says so, in the
  query block and the Vault Search view, instead of listing every match
  (#925).
- Markdown: a row next to a git-gutter hunk is its context only while it
  matches the base, so a neighbouring change's text no longer goes into the
  hunk's identity (#886).
- Markdown: a table's menu Cut clears its cells only after the clipboard has
  the text, so a clipboard write that fails leaves the cells as they were
  (#888).
- Markdown: Rename Heading also updates the links to the heading in canvases:
  a text node's links are rewritten, and a file node whose subpath names the
  heading takes the new name. Every heading rename reads every canvas once,
  with no time limit (#913).
- Markdown: the editor page takes a message as the extension host's only from
  the host's own window, so a frame in a note (including one removed right
  after it posted) cannot pass as the host (#850).
- Markdown: a panel whose edits the host refuses 8 times in a row (about 30 s)
  stops retrying, turns read-only with the typing kept and says so; a host
  that is only slow is still retried (#897).
- Markdown: a save's two flushes of the open panels share one 1.2 s budget,
  so a panel that does not answer no longer makes the save wait 2.4 s and
  risk VS Code dropping the save listener (#891).
- Markdown: a block link whose `^id` cannot be written to the other note
  links to the note instead, and says why; in the same note, a block that
  changed since the list was made gets no link and a message (#903).
- Markdown: a folder created or moved into a vault is walked only up to the
  listing limit, and a full index refuses new files with the existing
  "more than 50,000" warning (#925).
- Markdown: a vault search stops after ten notes too slow to evaluate and
  says so, as its README already promised, instead of going on for every slow
  note (#900).
- Markdown (Cursor): a Git state change reads only as many changed notes as
  its warm-up cap needs, instead of every changed file (#925).
- Lumiere PDF: a note card closes when its mark is removed while it shows,
  instead of shutting every other note out; a pointer that has left the
  viewer no longer opens a card (#922).
- CI: every GitHub Action is pinned to a full commit SHA, and Dependabot
  updates the composite actions' pins too (#917).

## 0.1.25 (2026-11-23)

- Markdown: Mermaid preparation respects the renderer’s input-size limit, and
  disabling/re-enabling diagrams cannot restore an obsolete theme configuration.
- Markdown: Mermaid defaults follow the editor’s light, dark and
  high-contrast colors, without inverting colors written in a diagram. Diagrams
  are flat, as in Obsidian: no offset shadows, nodes outlined clearly, lifelines
  quieter than messages. Pie slices, Sankey nodes and other category colors use
  the editor’s chart colors, so they can be told apart. Theme changes refresh
  cached diagrams; the inspector uses the same SVG.
- Markdown: regression tests exercise trusted Mermaid labels through the real
  DOM-backed sanitizer, including namespace and unsafe-URL boundaries.

## 0.1.24 (2026-11-23)

- PDF: bookmarks, your own named places in a PDF (#867). **PDF: Add Bookmark**
  (⌘D, Ctrl+D on Windows and Linux) saves the page and the point on it, under
  a title that starts as the outline section you are in (Escape cancels).
  **PDF: Go to Bookmark…** is a Quick Pick of the PDF's bookmarks with rename
  and delete buttons on each; going to one is a jump that Back returns from.
  A **PDF Bookmarks** view in the Explorer, shown only while a PDF is active,
  lists them, with Rename, Delete and Add Bookmark. They are kept beside the
  annotation file, as `<sha256>.bookmarks.json` in
  `lumiere.pdf.annotations.folder`, so the PDF is never written (a PDF in a
  protected folder can have them) and another VS Code window shows a change
  when it lands. MCP tools for bookmarks (#864) come later.
- Agent bridge (MCP): Cursor now starts the bridge's stdio shim through its
  documented `vscode.cursor.mcp.registerServer`, told this window's process
  id. The bridge no longer accepts its token in the URL (`/mcp/<token>`); it
  is read from the `Authorization` header only (#864).
- Agent bridge: a tool's file argument (`open_pdf_location`, `get_pdf_info`,
  `find_notes_citing_pdf`) must name a PDF inside the window's workspace
  folders. A path outside them, through `..` or a symbolic link, is refused,
  and so is a folder named like a PDF. The real path of a folder the window
  opened through a link (`~/vault`) is read as that folder's own.
- Agent bridge: new read-only tools `get_pdf_info` (page count, position,
  bookmarks, hash, protected folder) and `find_notes_citing_pdf` (the notes
  that link to a PDF, with page and quote); `open_pdf_location` says which
  page it opened.
- Agent bridge: `open_pdf_location` no longer disturbs the editor the user is
  typing in. It used to open the PDF as a new tab of the focused group, which
  could hide the note being edited (the keyboard stayed in the hidden note) and
  left an open viewer where it was. A PDF that is already open is now shown
  where it is, and one that is not opens beside the current editor; the
  keyboard focus, the active group and the editor in front stay put. Open PDF
  at Location from a link or the palette is unchanged.
- Agent bridge: `get_ide_context` and the resource `lumiere://ide-context`
  tell an agent where the user is in Lumiere (the active note with its
  selection and headings, the PDF viewed last with its page and selected
  passage or region, and the open Lumiere tabs), which text-editor
  integrations cannot see in a custom editor.
- PDF: a side panel inside the viewer, for a PDF in a floating window (#867).
  A PDF moved with **View: Move Editor into New Window** has no side bar, so
  the PDF Outline in the Explorer is out of reach (reaching it means clicking
  the main window, which makes that window's note the active editor and hides
  the PDF Outline). **PDF: Toggle Side Panel**, and a button in the editor
  title bar (floating windows have one too), show a panel on the viewer's left
  that goes with the PDF: **Thumbnails** (drawn only for the pages in view),
  the **Outline** with Follow Cursor, your **Bookmarks** with Add, Rename and
  Delete, and every **Annotation** in reading order with its colour, the text
  it marks and its note. Each takes the viewer to a place, and Back returns.
  It is hidden at first; it looks like VS Code's own side bar and Panel
  (theme colours, 22 px rows, twisties and indent guides, a sash to resize it,
  the keys of a VS Code list, high-contrast themes). The PDF Outline in the
  Explorer is unchanged: it still shows only while a PDF is active.
- Release workflow: a version published as a Marketplace pre-release is a
  GitHub pre-release too.
- Markdown: a long run of `[[` with no `]]` after it no longer renders in
  quadratic time (a note or diff of 100,000 `[` took 0.3 s, 400,000 took 3.3 s;
  now 0.1 s and 1.0 s).

## 0.1.23 (2026-11-22)

The same extension as 0.1.22, published on the Marketplace as a release
instead of a pre-release.

- Release workflow: the version's heading in this changelog picks the
  Marketplace channel. A heading marked `(pre-release, …)` publishes a
  pre-release, and any other a release. The VSIX is packaged for that channel
  (`pnpm package:release` or `pnpm package:pre-release`), and the release
  stops if the VSIX's own pre-release mark disagrees, since the Marketplace
  takes the channel from the VSIX.

## 0.1.22 (pre-release, 2026-11-22)

- Markdown: a jump to a heading (a click in the Markdown Outline, Go to Heading,
  a `[[#Heading]]` link, a Search match) no longer flickers. The heading was
  painted for a frame or two under the sticky heading bar that appears with the
  jump, then the whole note shifted down by the bar's height. The first scroll
  now leaves room for the bar the heading will have, and what that leaves to
  correct (the bar's row height, a bar that draws late) is corrected before the
  frame is painted, so the first frame shows the heading where it stays (#859).

## 0.1.21 (pre-release, 2026-11-22)

- Markdown: a link to a local HTML file in the vault (`[Open](/wiki/diagram.html)`),
  and the Open button of an HTML embed's card, open the page in VS Code's
  Integrated Browser (`workbench.action.browser.openFile`), where the window has
  one and the workspace is trusted. Open Link to Side opens it beside. Where the
  window has no Integrated Browser (Cursor, an older VS Code), and in Restricted
  Mode, the file opens as text, as before. This replaces the HTML viewer tab of
  0.1.20, which Lumiere no longer draws: its command, `lumiere.markdown.htmlViewer.open`,
  and its setting, `lumiere.markdown.plugins.htmlViewer.enabled`, are gone (#831).
- PDF: a left click on the small note icon by a mark shows the mark's note at
  once. The click used to close the card, so only resting the pointer on the
  icon showed the note. The card stays while the pointer is on the icon or the
  card; a press anywhere else closes it. The icon's pointer is now a hand.

## 0.1.20 (pre-release, 2026-11-22)

Fixes for several VS Code windows, the review bot's findings, Obsidian 1.15.0 parity
(#698, #699, #787) and owner requests: tweet embeds, the HTML viewer, images
showing their source at the caret, axis-locked scrolling. `main` is now the VS Code
and Cursor extension only; the other hosts are on `hosts-snapshot-2026-11-21`.

- Markdown: links to a PDF, an image or another attachment, and links to
  excluded notes, are no longer dimmed as if their file were missing (#698).
- Markdown: the heading, block or match a jump lands on (a link, the
  Outline, Go to Heading, Search) flashes in the highlight colour. The flash
  had no colour, so nothing showed.
- DeepSeek Harness, the desktop app and the web app: a file in a vault can no
  longer run as a page or a script on the editor's origin. The images, audio
  and video a note shows are served as themselves, and sandboxed if opened on
  their own. A PDF is served as itself but not sandboxed: Chrome refuses to
  show a sandboxed PDF, and its viewer runs on an origin of its own. Anything
  else (an HTML page, a script) is served as a download. A note's page runs
  only its own scripts (by nonce) in DeepSeek Harness and the desktop app, and
  the desktop app's tabs frame it in a sandbox that stops it navigating the
  window or starting downloads. The page still shares the window's origin
  (#744).
- Markdown outside VS Code (DeepSeek Harness, the app, the desktop app):
  Undo and Redo work. Each note keeps its own steps, a run of typing undoes
  at once as in VS Code, and a save keeps the steps. Another program's
  change to the note is one step: Undo takes it back first (#743).
- Markdown: Obsidian's default editor keys work where VS Code and Cursor
  leave them free in a note: Mod+/ toggles a comment, Mod+L a checkbox (not
  in Cursor, whose chat has the key), Mod+Alt+Enter opens the link at the
  caret to the side, and on macOS Cmd+Option+F opens Replace. Keys that
  already do something here (Mod+D, Mod+E, Mod+O, Alt+Enter, Mod+Enter) are
  left alone; CAPABILITIES.md lists each (#699).
- Markdown: the find bar's match shows the Markdown around it in Live
  Preview, as Obsidian's search highlight does, now also on a footnote
  reference or an image, which otherwise stay rendered under a selection
  (#699).
- Markdown: a note keeps its folds, as Obsidian keeps them per file.
  Reopening the note, opening it in a second panel or reloading the window
  shows the headings and lists folded as they were left. Two open panels
  keep their own folds; the note keeps those of the panel last folded in,
  so editing or closing the other panel does not undo them (#698).
- Markdown: a foldable callout starts as its note says (`-` closed, `+`
  open) whenever the note loads, as in Obsidian, which keeps no record of
  it. Reloading the window no longer brings back callouts opened or closed
  before; a toggle still lasts while the panel is open, and through a
  rename (#698).
- Markdown: `[[^^` offers every block in the vault, not only those that
  already have an `^id`, as in Obsidian. Picking one without an id gives it
  one (six hex digits) at the end of the block, in this note or the other.
  The block being typed in is not offered (#698).
- Markdown: drag a heading in **Markdown Outline** to move its section, with
  its subheadings, as in Obsidian's Outline. Dropped on a heading, the
  section goes before it; dropped below the last heading, to the end of the
  note. One Undo takes the move back (#699).
- Markdown: **Rename Heading…** is in a note's right-click menu on a heading
  line, as Obsidian's editor menu offers it, in VS Code and outside it. It
  renames the heading and updates the links to it (#699).
- Markdown: **Search Vault…** searches the vault with Obsidian's search
  syntax (the one `query` blocks use) and lists the matching notes and their
  lines in the Explorer's **Vault Search** view, as Obsidian's search pane
  does. Click a line to open the note there; the results follow edits
  (#699).
- Markdown: while you edit a `$$` formula, the formula stays typeset just
  after its source, below it when the `$$` have their lines to themselves
  and inline otherwise, as in Obsidian; it follows your typing. With the
  note unfocused the formula stays rendered. This reverses the source-only
  reveal of #269 (#698).
- Markdown: **Fold All** and **Unfold All** also collapse the note's
  Properties, as in Obsidian, where Unfold All does not expand them either.
  In Source mode, or with Properties shown as YAML, **Toggle Fold
  Properties** folds and unfolds the front matter (#787).
- Markdown: **Follow Link**, **Open Link in New Tab** and **Open Link to
  Side** also follow a reference link (`[text][label]`, `[text][]`) through
  the note's definition, and search the vault for a tag at the caret, as
  Obsidian's commands do. Their keys are unchanged (#787).
- Markdown: `-` on a selected image shrinks it down to 20 px, as in
  Obsidian, rather than stopping at 25 px (#787).
- Markdown: sorting a table by a column compares the text each cell shows,
  as Obsidian does, not its Markdown: `[[Note|Zed]]` sorts as "Zed" and
  `**b**` as "b" (#787).
- Markdown: link suggestions, the quick switcher and the other fuzzy
  pickers ignore accents, as Obsidian 1.15.0 does: `cafe` finds `café`, and
  a query typed with an accent puts the notes that have it first (#787).
- Markdown: Backlinks sorts note names by their numbers, as Obsidian does:
  "Note 2" comes before "Note 10" (#787).
- Markdown: in Vim mode `gc` no longer toggles a comment. Obsidian's Vim has
  no `gc`; Mod+/ still toggles one (#787).
- Markdown: Rename Heading… accepts any name, as Obsidian does, `#`, `|`, `^`,
  `[` and `]` included. Links to the heading get the name as Obsidian writes
  them (those characters as spaces) and still reach it. A link to a heading
  with a `%` in its name, such as `[[Note#100% done]]`, now reaches it
  (#787).
- Markdown: **Insert Current Date** and **Insert Current Time**, Obsidian's
  Templates commands, write the date or time in the Templates formats at the
  caret (no keys, as in Obsidian). Template variables match in any case:
  `{{Title}}` and `{{DATE:YYYY}}` are filled in like `{{title}}` and
  `{{date:YYYY}}` (#787).
- Markdown: Obsidian's quick switcher keys work in Lumiere's Quick Switcher:
  Mod+Enter opens the note in a tab that stays open, Mod+Alt+Enter opens it
  to the side, Shift+Enter creates a note with the typed name and
  Mod+Shift+Enter creates it in a new tab. They apply only while the
  switcher is open. With nothing typed, it also lists the images, PDFs and
  other attachments recently opened from it, as Obsidian does (#787).
- Markdown: bold, italics, strikethrough, highlight (and its colours), inline
  code and inline math wrap a selected line's text after its list, quote,
  task or heading marker, and leave the spaces at the selection's ends
  outside, as Obsidian 1.15 does; a selection running over a table, code
  block or math block skips its lines (#787).
- Markdown: Set Heading, the list, quote and checklist commands, Insert Code
  Block, Insert Math Block and Insert Callout include the line a selection
  ends at the start of, as Obsidian 1.15 does, whichever way it was made
  (#787).
- Markdown: Toggle Blockquote quotes the blank lines of a selection too, as
  Obsidian does, so a blank line among quoted ones is quoted instead of the
  others losing their quote (#787).
- Markdown: with several carets or selections, Set Heading, the list, quote
  and checklist commands, Insert Link, Insert Wikilink, Insert Embed, Insert
  Horizontal Rule, Insert Code Block and Insert Math Block act at every one,
  as in Obsidian; they used only the main one (#787).
- Markdown: Swap Line Up and Down move a list item with the items and lines
  under it while Smart lists is on, as Obsidian 1.15 does: past its sibling,
  out of its parent upwards and into the next item downwards, numbers
  staying in place (#787).
- Markdown: a highlight coloured with a square emoji (`==🟥text==`, and
  🟧🟨🟩🟦🟪) shows in its colour, in the note and in embeds, as Obsidian
  1.15 reads it; the colour commands treat it as that colour (#787).
- Markdown: the link keys and clicks are Obsidian 1.15's. With the caret in
  a link, Alt+Enter follows it, Mod+Enter opens it in a new tab (the note
  stays open) and Mod+Alt+Enter to the side; they also follow reference
  links and search a tag, and work in table cells. Mod-click and a middle
  click open a link in a new tab, Mod+Alt-click to the side; a plain click
  still reveals the link's source. Page Preview loses Alt+Enter: it opens on
  a Mod-hover or with **Preview Link at Caret** in the Command Palette
  (#699).
- The desktop app, the web app, the iPad app and the DeepSeek Harness
  integration left `main`, which is now the VS Code and Cursor extension
  only (owner decision, 2026-11-21). They live, frozen, on the
  `hosts-snapshot-2026-11-21` branch (commit `db1a5aaf`), which takes no
  further changes from `main`. The entries above that name them describe
  that branch, not this release.
- Markdown: the Sketches plugin (drawing with Apple Pencil in a note) and
  the `packages/ink` it drew with left `main`. It ran only in the iPad,
  desktop and web apps, which provided a canvas; in VS Code and Cursor it
  never started, but its setting `lumiere.markdown.plugins.sketch.enabled`
  ("Draw with Apple Pencil in a note…") still showed in the Settings editor.
  The setting and the hidden Insert Sketch command are gone; a value left in
  settings.json is dimmed as unknown, and a `*.sketch.svg` file still shows
  as an image. The plugin lives on the `hosts-snapshot-2026-11-21` branch.
- Markdown: the note's right-click menu offers Rename Heading… on a heading
  far down a long note, before the editor has parsed that far.
- Markdown: the caret on an image shows its source again, as Obsidian 1.12
  did, and the image stays shown: below the source when the image is alone
  on its line, right after it in a line of text. It hides again when the
  caret leaves. A click still selects the image for `+`, `-`, `0`, Enter,
  Tab and Delete, now with its source shown, a double-click still opens
  the inspector, and the arrow keys move through the source instead of
  selecting the image (owner request).
- Markdown: sorting a table from a cell you are editing orders that cell by
  its shown text like every other row. With the caret in a cell such as
  `**z**`, **Table: Sort Ascending** compared its Markdown, so it sorted
  before `a`; it now sorts after it, as from the header (#808).
- Markdown: a `$$` formula in a line of text that the caret is in shows its
  source and its preview as soon as Live Preview starts in an editor that
  already has the focus. It stayed typeset until the caret moved (#809).
- Markdown: Rename Heading to a name with formatting, such as
  `New [[Target|Alias]]` or `[Label](url)`, writes links to the heading as
  it shows (`#New Alias`), so they reach it; they were written with the
  name as typed and led nowhere. A name no link could reach (only
  formatting, `L12`) is refused (#811).
- Markdown: with Vim on, in Insert mode, Cmd+Option+F on macOS opens Replace
  instead of deleting the character before the caret. Only Ctrl+H
  deletes backward there.
- Markdown: dragging a heading in **Markdown Outline** while another writer
  edits the note (or another program rewrites it) no longer moves a
  different heading. A drop is refused, with the message to try again, once
  the outline has refreshed to a changed note since the row was picked up
  (#818).
- Markdown: Follow Link, Open Link in New Tab and Open Link to Side (Alt+Enter,
  Mod+Enter, Mod+Alt+Enter) on a reference link in a table cell open its
  destination. The cell's editor held only the cell, so a definition written
  below the table (`[r]: https://example.com`) was not found (#822).
- Markdown: a tweet written as an image, `![](https://x.com/user/status/ID)`
  (or twitter.com, or a mobile. address), now embeds as in Obsidian: the tweet
  shows in the note in the VS Code theme, sized to its content. In an
  untrusted workspace it shows a card with an Open button and loads nothing.
  YouTube links are not embedded, though Obsidian embeds them: VS Code's
  webview sends no referrer, and YouTube's player answers Error 153. Removed,
  because Obsidian has none: the Spotify, SoundCloud, Vimeo, Hugging Face and
  npm cards, every Bilibili card (video, bangumi, UP space and live room), and
  the YouTube video, playlist and channel cards, with their title and cover
  lookups and the setting `lumiere.markdown.onlineVideos.bilibiliPlayer`. Links
  to those sites are plain images, which fail to load. A Bilibili player is
  tracked in #835.
- Markdown and PDF: a trackpad or wheel scroll that is nearly straight up and
  down, or sideways, now scrolls along that one axis, as VS Code's editor
  does; a clearly diagonal one still pans freely. Over a wide table, a
  vertical gesture scrolls the note and no longer nudges the table sideways,
  and a sideways one scrolls the table. It follows `editor.scrollPredominantAxis`
  (on by default; turn it off to scroll every gesture freely) and is decided
  once for a whole gesture, momentum included, so a swipe does not change
  axis in the middle. Pinch and Ctrl, Cmd and Shift wheels are untouched
  (owner request).
- PDF agent bridge: a window starting no longer removes the discovery file of
  another window that started at the same moment, which left an agent unable
  to find that window. The sweep that clears a crashed window's file could,
  if the crashed window's port had been given to the other window and its
  file written in between, remove that new file. Each window's file now has
  a name of its own, `<port>-<pid>-<random>.json`; a file an earlier version
  named `<port>.json` is still read and swept (#830).
- Markdown: a link to a hidden file, such as `[peek](.hidden.md)`, opens the
  file its preview shows. With a `.hidden.md` both in the note's folder and
  at the vault root, the preview showed the one beside the note and a click
  opened the root's. A click and a preview now look in the same places, in
  the same order (a bare name beside the note, then at the vault root), and
  a click makes a note only when neither has the file. A click on a bare
  link to another kind of file, such as `[x](image.png)`, now opens the
  vault root's file when none is beside the note; it did nothing (#823).
- Markdown: a link to a heading of the note it is in (`[jump](#Part)`),
  inside a hidden note such as `.raw/captured/page.md` that an embed or a
  preview showed by its path, now previews its heading. It said "Resource
  not found", because the vault index skips hidden folders and has no
  entry for the note the link is in (#824).
- Markdown: Insert Code Block and Insert Math Block with several carets or
  selections on one line put one block around the line, instead of two empty
  blocks with the text left outside them (#810). Insert Math Block, Toggle
  Inline Math, Insert Wikilink, Insert Embed, Insert Callout, Insert
  Footnote, Insert Table and the table commands, the checklist commands, Add
  file property (Mod+;), Add alias and Clear file properties no longer
  change a note whose editor has turned read-only after it stopped syncing
  (#812). Neither do tables in such a note: a cell no longer opens, an open
  cell takes no typing or formatting, and table commands, sorting, the
  table clipboard and moving rows or columns write nothing.
- Markdown: a link to a local HTML file in the vault (`[Open](/wiki/diagram.html)`)
  opens the page in a tab of its own, in a trusted workspace, instead of the
  file's source. The tab is a webview whose page is the file, with the file's folder
  as its base, so relative styles, scripts and images load from the vault; the
  extension listens to nothing it posts. In Restricted Mode, and when the HTML
  Viewer plugin is off, the file opens as text. An HTML file embedded in a note
  (`![[diagram.html]]`, `![alt](/wiki/diagram.html)`, an `html-embed` block, with
  the size syntax of the Embed HTML and HTML Embed community plugins) shows a card
  with Open and Open as Text, not the page: VS Code does not serve a vault file to a
  frame in the editor. docs/PARITY.md, "Community plugin compatibility", lists
  each difference (#831).

Fixes for several VS Code windows open at once, each with a test; checked
with two real windows on one profile.

- PDF agent bridge: an agent finds the window of a folder opened through a
  link (such as anything under `/tmp` on macOS), and the window a folder was
  added to while the bridge ran. A window that closes takes its discovery
  file with it, a crashed window's file goes even when its process id is
  taken again, and an agent's next call after its window reloads reaches the
  new bridge; after its window closes it is told no window has its folder.
- PDF: a pane that saves nothing new no longer writes over marks another
  window made a moment before.
- Markdown: a passage attached in Codex by Copy Link for Agent keeps its file
  when another window copies one with the same name.

## 0.1.19 (pre-release, 2026-11-20)

- PDF: notes on marks are Markdown. Rest the pointer on a highlight,
  underline, strikeout or squiggly mark that has a note, and the note shows
  in a card drawn like VS Code's hovers, with working web links; a small icon
  marks the marks that have one. **Edit Note…** writes the note in that card,
  in a multi-line field, instead of a one-line prompt, and **Highlight with
  Note** highlights the selected text and opens its note to write (#778).
- Markdown and PDF: leaving a Lumiere editor brings VS Code's Outline back
  without taking the keyboard focus, which could pull it out of an editor in
  another window (#777).
- Markdown: a Markdown link into a hidden folder, such as
  `[source](/.raw/captured/page.md)`, now shows its file in the hover preview
  and in an embed. A click already opened it, but the preview said "Resource
  not found" (#779).

## 0.1.18 (pre-release, 2026-11-20)

Fixes from a full code review (#775), each with a test.

- Markdown: text after a closing `$$` on a later line of a formula is kept;
  typing while images are imported no longer drops the paste.
- Markdown: large notes and vaults are faster. Inserting a table row redraws
  only its cells, a note is not hashed again on every edit, `.base` embeds
  send a tenth of the data, embeds load as they come near the screen, and
  listing a vault reads only what it needs first.
- Markdown: Ctrl/Cmd+E switches from the text editor to Lumiere only in a
  `.md` or `.markdown` file, not in diff editors, untitled files or notebook
  cells.
- PDF: annotations saved in another window show up in this one; a PDF engine
  that stops working says so and offers Reload; files over 512 MB are
  refused; a PDF embed turns pages without reopening the file; the context
  sent to an agent includes the selected region's image.
- Windows: Git features find a note's repository however Windows spells the
  folder (a short name such as `RUNNER~1`, or another case).
- App and desktop (preview): the file tree can create, rename, move and
  delete (to the system trash), and draws only the rows in view; the window
  shows at once; Git asks before it runs in a vault and blocks hooks; on
  Windows the server starts without a console window, and a save waits for a
  program that briefly holds the note open.

## 0.1.17 (pre-release, 2026-11-19)

- PDF: the right-click menu on selected text shows **Highlight**,
  **Underline**, **Strikeout** and **Squiggly** side by side; the **Mark
  Text** submenu and **Add Annotation…** are gone (use **Copy link to this**
  to hand the text to an agent). **Edit Note…** on a mark is unchanged.

## 0.1.16 (pre-release, 2026-11-18)

- Markdown: an open note is saved 2 s after your last edit, as in Obsidian
  (`lumiere.markdown.editor.autosave`, on by default; it steps aside when
  VS Code's own `files.autoSave` is on).
- Markdown: three Obsidian settings Lumiere can honour.
  `links.focusNewTab` (off keeps the focus in the note when a link opens in a
  new tab or to the side), `vault.showUnsupportedFiles` (the Quick Switcher
  lists every file) and `attachments.deleteUnlinkedAttachments` (when you
  delete a note in VS Code, offer to delete the attachments only it used).
- Markdown: **Download Attachments for Current File** shows a checklist of the
  images to download, names files from the server's `Content-Disposition`,
  downloads image URLs in properties too, skips responses that are not images
  and reports them, and never overwrites an existing file.
- Markdown: Insert Callout, Toggle Checklist Status and Cycle List Checklist
  do nothing inside a table cell; Insert Callout follows Obsidian's rule for
  wrapping a line or inserting at the caret; Clear Formatting leaves a plain
  `[[Page]]` link alone.
- Markdown: a rename whose Always Update choice cannot be saved still updates
  its links, and says why the choice was not kept.
- Markdown: the Git diff view pairs each changed block with the one it most
  resembles and splits lists into items, as VS Code does.
- PDF: zooming no longer flashes a page blank for a frame on a slow machine:
  a page keeps its picture until the zoomed one is ready.
- PDF: **Save Annotations into This PDF** no longer loses annotations made
  while it writes, saved by an overlapping write, or brought back by Undo, and
  never writes over a newer PDF it was not shown.
- DSH and the Lumiere app: an outside change to a note with unsaved typing is
  merged into it instead of being overwritten by the next save; where both
  changed the same lines, the other version is kept in `Note (conflict).md`.
  Files are written and read only after checking they are inside the
  workspace, and a page can no longer make the host trust a folder (a note
  opened by absolute path from outside every registered workspace is
  refused).

## 0.1.15 (pre-release, 2026-11-18)

- Markdown: drag across a rendered callout's text to select it, and copy
  it; the selection no longer collapses into the callout's source.
- PDF: annotate from the context menu; the Annotate button, mode, tool and
  colour pickers are gone. Select text and right-click for **Highlight**,
  **Add Annotation…** (a highlight with a note you type) or **Mark Text** ▸
  Underline, Strikeout, Squiggly. Right-click one of your marks for **Edit
  Note…**, **Change Color** ▸ and **Delete Annotation**. As in macOS Preview,
  ⌃⌘H highlights, ⌃⌘U underlines and ⌃⌘S strikes out the selected text
  (Ctrl+Alt+H / U / S on Windows and Linux); ⌃⌘A / Ctrl+Alt+A no longer
  does anything. Ink, shapes, text boxes, notes and stamps can
  no longer be drawn; ones you made before still show, and their context menu
  recolours or deletes them.

## 0.1.14 (pre-release, 2026-11-17)

- PDF: the status bar shows the history back/forward, previous/next page,
  zoom and find buttons in VS Code too, not only in Cursor
  (`lumiere.pdf.toolbar.statusBarButtons: auto`; `never` hides them).
- Copy Link for Agent writes an `@` locator, a blank line, the quoted
  selection and a newline. From a PDF the locator is `@papers/a.pdf#page=3`
  instead of a Markdown link, so a pasted copy no longer makes a backlink
  overlay; **PDF: Open Location…** reads the locator.

## 0.1.13 (pre-release, 2026-11-17)

- Code block Copy buttons now briefly show **Copied** with a success animation
  after the clipboard write succeeds.

## 0.1.12 (pre-release, 2026-11-16)

- Fixed (Obsidian compliance audit, 2026-11-16): property links survive
  renames to names with quotes, relative links name the right note, Insert
  Template merges properties, **Always Update** is kept per vault, and
  renames update `.canvas` files and notes the index has not read yet.
  After review: a note that cannot be read no longer stops a rename, notes
  typed in during a rename are not edited at stale positions, `%%`
  comments end where Obsidian ends them, child tasks tick through block
  embeds, and templates keep the note's properties valid. Known
  limitations: **Always Update** is kept per workspace folder (vaults
  sharing a folder share it), and a user-level `always` from an earlier
  version is not migrated. Details in `packages/markdown/CHANGELOG.md`.

- Daily Notes is removed from Lumiere's Markdown editor, with its three
  commands and four settings; VS Code ignores the settings now that nothing
  declares them, so no migration is needed. Templates stay. See
  `packages/markdown/CHANGELOG.md`.

- Fixed (review 2026-11-15), in DSH, the app and the plugin core:
  - Opening a note by absolute path in DSH no longer locks its session's
    workspace out until DSH restarts.
  - When a note changed on disk while you were typing, your text is saved
    and the other version is kept beside it as `Note (conflict).md`, instead
    of being overwritten silently.
    Typing done while that save checks the disk is kept too; before, a
    note that was clean when the save started took the other version over
    it.
    A save that cannot read the file to make that check fails, instead of
    writing over it.
  - A note no longer shows up, or gets saved, empty when a file watcher fires
    in the middle of Lumiere's own save.
  - HTML, SVG and script files in a vault can no longer run on DSH's or the
    app's origin.
  - A listener failing while the host handles a file change or a closed note
    is logged instead of becoming an unhandled rejection.
  - Shutting down no longer briefly restarts a plugin whose optional service
    stops first, optional settings with a minimum, maximum or pattern may be
    left unset, and a setting's default can no longer be changed by mutating
    a parsed value.
  - Markdown and PDF fixes are listed in `packages/markdown/CHANGELOG.md` and
    `packages/pdf/CHANGELOG.md`.

- Mermaid diagrams: Inspect, Copy and Edit are now three equal buttons, evenly spaced and flush with the right edge (Inspect shows its name instead of a small ⤢). The `mermaid` label sits in that corner and gives way to them on hover or keyboard focus.

- Fixed: Vim `j`/`k` could skip several source lines inside a revealed Mermaid diagram or other source-visible Live Preview block.

- **Lumia is now Lumiere.** The Extensions view, the Marketplace listing
  (**Lumiere: Obsidian-style Notes and PDF Reader**), **Reopen Editor With…**,
  the Command Palette (**Lumiere: …**), the Settings UI and messages say
  Lumiere. The extension id, commands and `lumiere.*` settings are unchanged.

- Lumia: `[[paper.pdf#` suggests the PDF's bookmarks, and picking one
  inserts `[[paper.pdf#page=5|Methods]]` (`[Methods](paper.pdf#page=5)` with
  wikilinks off), which opens that page.
- Lumia PDF: Chrome-aligned Copy link Quotes and vault Markdown backlink overlays; sidecar highlight create removed (legacy `#hl-` open kept). Regions / `viewrect=` opt-in (`lumiere.pdf.regions.enabled`, default off). Details in `packages/pdf/CHANGELOG.md`.
- Lumiere PDF is rebuilt on EmbedPDF 3: more exact text geometry, no zoom flicker, rotated pages in Markdown PDF embeds. Wheel and pinch zoom are EmbedPDF's (a notch zooms by 1.2), annotation files are version 2 (older ones are converted when read), dark paper still works, and the extension is larger (a 7.9 MB PDF engine). Details in `packages/pdf/CHANGELOG.md`.
- **Lumière is now Lumia.** Its name in the Extensions view, **Reopen
  Editor With…**, the Command Palette (**Lumia: …**), the Settings UI and
  its messages says Lumia, and so does Lumia PDF. The extension id
  (`t04dJ14n9.lumiere`), command ids and `lumiere.*` settings are unchanged,
  so an installed copy updates in place and keeps its settings and
  keybindings.

- **Lumière for iPad (preview)**: the same window on the iPad, over the
  app's own folder and folders picked in Files, with no server (`apps/ipad`).
  On a narrow screen the note takes the whole width and the files or the
  outline float over it. More… in the edit menu opens Lumière's right-click
  menu, and the keyboard stays down until you tap the note. PDFs open in
  tabs in Lumière's PDF viewer, in the web app too, and a note's images,
  videos and embedded PDFs show. One tap is enough on the editor's
  buttons. The window takes Liquid Glass: the note runs edge to edge
  under floating glass capsules and panels.
- **Lumière desktop and the web app**: a lighter tab bar, with tabs as soft
  pills. Plugins that need what the app cannot give them (Git, VS Code)
  are off there.
- **Lumière for the web (preview)**: the desktop app's window in a browser,
  with no server and offline (`apps/web`). Open a folder of your own
  (Chromium) or keep notes in the browser; it comes back where you left it.
  The same host runs in the iPad app next (`packages/host-web`).

- **Lumière desktop (preview)**: Lumière's editor in a window of its own, in
  the spirit of Typora (`apps/desktop`, Tauri), laid out as VS Code: the
  vault's files on the left, the note's outline on the right, notes in tabs.
  Settings opens as a tab (⌘,), with search, as VS Code's Settings editor.
  Color Theme follows the system or stays light or dark. ⌘W closes the
  shown tab while others are open, ⌃⇥ goes back to the last tab, and
  ⇧⌘] / ⇧⌘[ step through them. ⌘B and ⌥⌘B hide the files and the
  outline. Open Folder… uses the native picker, and
  Markdown files open from Finder or the command line. Unsaved notes are written when you quit. The same window
  also runs in a browser (`packages/app`). PDFs open in tabs in Lumière
  PDF's viewer, from the files, Finder or the command line.
- Outside VS Code (the desktop app, DeepSeek Harness), right-clicking in a
  note shows Lumière's menu as in VS Code: Copy Link for Agent with text
  selected, formatting and highlight colours, then Cut, Copy and Paste.
- **DeepSeek Harness**: Obsidian settings in `.obsidian/app.json` now apply,
  including when the folder is created after the vault opens.
- Fixed outside VS Code: the host could not stop while a note's page was
  open.

- **Toggle Text Editor** (Ctrl/Cmd+E): after switching Lumière ↔ the host text
  editor, close the leave-behind sibling tab of the same file so only one tab
  remains (BH-011 / BH-003). Dirty tabs are left alone.
- **DeepSeek Harness**: Lumière's Markdown editor runs in DeepSeek Harness
  0.2.1 or later, as a DSH plugin (`packages/dsh`): notes open in Lumière in
  DSH's preview sidebar and save as you type. Paths that leave the workspace,
  including through `..` or a symbolic link, are refused. PDFs, Git features
  and the side views stay VS Code and Cursor only for now.
- Fixed: Current-line authorship (gitBlame) could throw "Disposed: gitBlame
  is stopped" into the editor while the plugin restarted.

- **Toggle Text Editor** (Ctrl/Cmd+E): switch the active Markdown note between
  Lumière and the host's built-in text editor. Deliberately not Obsidian's
  Live Preview ↔ Source binding; that remains the unbound Toggle Live
  Preview/Source Mode command. Selection/caret are not restored across the
  switch.

- Renamed to **Lumière: Markdown Editor and PDF Reader**, extension ID
  `t04dj14n9.lumiere`. Settings, commands, views, context keys and editors
  move from `markdownWorkshop.*` and `pdfWorkshop.*` to `lumiere.markdown.*`
  and `lumiere.pdf.*`; the Markdown editor is shown as "Lumière", the PDF
  reader as "Lumière PDF", and the output channel is "Lumière". Settings under
  the old names are not carried over: set them again under the new ones, and
  uninstall `t04dj14n9.vscode-workshop`, which would claim the same files.
  The IDE context packet keeps its `product` values (`markdownWorkshop`,
  `pdfWorkshop`), so agents that read it need no change.
- Open Settings and Change Setting no longer freeze Cursor's window for 15
  to 75 seconds (Markdown and PDF). The Settings editor is opened without
  sending it back to the extension.
- Markdown Workshop and PDF Workshop ship as one extension, `t04dj14n9.vscode-workshop`,
  with custom editors for both `.md` and `.pdf` files. Their histories are in
  `packages/markdown/CHANGELOG.md` and `packages/pdf/CHANGELOG.md`.
- Every plugin runs on `@workshop/core`, built on Cordis; the previous
  in-house kernel, the PDF plugin runtime and its Cordis shim are gone, as is
  the `pdfWorkshop.runtimeImpl` setting.
- One output channel, "Workshop", for both products.

## 0.1.1

- Marketplace icon at `media/icon.png`.
- Get started points at the VS Code Marketplace listing (`t04dJ14n9.lumiere`)
  and Extensions search, instead of a VSIX-only install.
