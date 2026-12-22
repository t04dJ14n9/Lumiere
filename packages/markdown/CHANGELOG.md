# Changelog

## 0.1.0 (unreleased)

- Markdown: Long property values (objects, lists and text) now scroll inside
  a lower box, so the note's body stays near the top. The limit is the same
  while you edit.

- Markdown: Scroll to the end of long link previews, see the destination
  above the text, and optionally preview without holding Ctrl or Cmd.
  Escape cancels pending previews and cards open away from the link.
- Markdown: Open the resource map, project overviews, maps and logs from
  the Projects sidebar in a compatible vault. Archived projects stay folded.
- Markdown: Keep the moving caret below pinned headings and scroll before it reaches the bottom edge.

- Markdown: Properties now recognizes objects and lists containing objects
  as JSON. Click a value to edit it as JSON and save it as YAML. Tagged
  and recursive values can be replaced directly in the YAML editor.

- Markdown: Properties shows objects and lists of objects in full as
  pretty-printed JSON. Long lines wrap without horizontal scrolling.
  Tag and list pills show the bottoms of letters like g and y.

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

- Markdown: Vim's `u` no longer takes one round trip per typed character
  after an insert. In Vim's insert mode the first key reaches the document at
  once and the rest follow when you pause for a second, leave insert mode,
  save or undo, and at most 1.5 seconds after the last send, so a text editor beside
  the note sees that typing a moment later.

- Markdown: the note's right-click Insert submenu now lists what Obsidian's
  does (Footnote, Table, Callout and Horizontal Rule, then Code Block and
  Math Block) after Link.

- Local Graph pane (`lumiere.markdown.localGraph`), the first webview view:
  the active note's neighbourhood, drawn by the graph page with
  `data-surface="sidebar"`. The graph plugin now starts with the window
  instead of the first Lumiere editor; starting only registers the pane, the
  commands and listeners. The neighbourhood walks `resolvedLinks`,
  `unresolvedLinks` and `backlinks` from the focus, so it never reads the
  whole vault, and a vault event redraws only when the index's `paths`,
  `links`, `tags` or `properties` counters moved.
- `lumiere.markdown.graph.openLocal` (Obsidian's `graph:open-local`) reveals
  the pane. `graph.localDepth` defaults to 1, range 1–5 (was 2, 1–3).
- A webview view's ready key (`<viewId>.ready`) is set while a plugin
  provides it, so its title actions can wait for their commands.
- The vault graph panel no longer starts a debounce timer on vault events
  while it is closed.
- Graph drawing restyled after Obsidian's (`style.ts`, `look.ts`): size by
  degree, labels below and cut at 18 characters, zoom label fade, hover
  neighbourhood, theme colours, no arrowheads, camera padding.
- Layout runs `d3-force` in the worker (new direct dependency of
  `@workshop/markdown`), seeded by `placement.ts`: the focus at the origin,
  neighbours on a ring, a hub's neighbours in a disk. `graph-layout.js` is
  built on its own without code splitting, since a blob-URL worker cannot
  load a shared chunk (it grows from about 5 KB to 34 KB).

- Plugins can provide sidebar webview views: `views.webviewView(viewId,
  { resolve })` hands over a view with the same `webview` as a panel's, its
  visibility and disposal, and `onPageReady`, which fires with the first
  message of each new page (after resolve, after HTML is set, and after the
  view is shown again, since VS Code destroys a hidden view's page). A
  manifest view with `type: "webview"` is contributed as a webview view.
  Registering loads nothing; the HTML and scripts load when VS Code first
  shows the view. No plugin provides one yet.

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

- Markdown: a **Lumiere** icon in the activity bar opens a side bar of its own
  for Lumiere's views. **Markdown Outline** and **Tags** (and **Backlinks** and
  **Forward Links**, when you turn them on) move there from the Explorer, as
  Obsidian keeps its sidebars apart from the file explorer, and **PDF
  Outline** and **PDF Bookmarks** from Lumiere PDF join them. The container is
  always there and each view says what it waits for ("Open a note in Lumiere…",
  "Open a PDF…") instead of appearing and vanishing with the tab in front, so
  switching between a note, a PDF and code no longer changes the Explorer's
  sections. **View: Show Lumiere** opens it. A view you moved before keeps its
  place; **View: Move View** puts one in the Explorer, the secondary side bar or
  the panel, and **View: Reset View Locations** puts every view back.
- Markdown: Markdown Outline no longer hides VS Code's own **Outline** in the
  Explorer while a note is open and brings it back afterwards.
- Markdown: the **Tags** view starts as Obsidian's does: a flat list, most
  used first. Turn on **Show Nested Tags** (or
  `lumiere.markdown.tags.viewNested`) to nest `a/b` under `a`. The title bar's
  sort item now cycles Obsidian's four orders, most used first, least used
  first, name A to Z and name Z to A (`lumiere.markdown.tags.viewSort` takes
  `frequency`, `frequencyReverse`, `name` and `nameReverse`).

- Changed: Backlinks and Forward Links, and the status bar's backlink count,
  show only beside a Lumiere note, as Tags does, and hide beside the text
  editor and other editors.

- Changed: A wikilink to a heading or block without its own text reads as
  Obsidian shows it (`Note > Heading`, `Note > ^id`, `A > B` for `[[#A#B]]`),
  in Live Preview, rendered blocks and the links' `displayText`. The vault
  snapshot version is 7, so cached vaults are parsed again.
- Fixed: A note whose webview gains the focus with nothing in it focused (the
  tab shown after Ctrl+W closes the one in front) focuses the editor.

- Changed: A Mermaid diagram that has not drawn yet shows as a blank panel
  the size the diagram is expected to be, instead of its source text.

- Fixed: Markdown Outline no longer rearranges its rows after a click in it.
  The scrolls the editor makes to hold the clicked heading in place while
  images above it load were followed as the reader's, and the accordion then
  closed the sections above. A scroll is followed now only after the reader's
  own wheel, pointer, touch or key input in the editor.
- Fixed: Expand All in Markdown Outline leaves the current heading in view.
  It reveals each row it opens, which left the outline at its end.

- Fixed: a new block ID's place (`at` and `before` in `blockId`) is in the
  editor's offsets, where a CRLF line break counts once, as the editor and
  `hostDocuments.apply` take it. It was in the file's offsets, so in a CRLF
  note the ID landed one character late per line above the block.

- Fixed: the vault parses a note with CRLF line breaks as its LF text and maps
  every offset back into the file's own text, so its footnote definitions and
  references, tables, and block, heading, section and list-item ranges match
  the LF copy's. `SNAPSHOT_VERSION` is 6, so cached notes are parsed again.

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

- The editor loads one copy of the Lezer parser runtime instead of two, about
  27 KB less code in the editor bundle (minified, before compression).

- Add property and Add alias on a note whose properties are not valid YAML now
  show an error message, also in Source mode and with the Properties sheet
  hidden, instead of only writing to the log.
- An edit below the Properties no longer parses their YAML again for the note's
  `cssclasses`; renumbering a long ordered list after a paste reads the list
  once; clicking a task checkbox no longer copies the whole note; the sync
  status is rewritten only when it changes; the list, blockquote, code block,
  checklist, Insert Callout and Follow Link commands reuse the note's parse
  instead of parsing it again.
- A rendered block whose processing fails now releases what it had started, and
  one failing cleanup no longer stops the others from running.

- Extensions can read the selected passage through the bridge envelope command.
- Copy and Send IDE Context retry a stale selection once and preserve the
  clipboard if the selection disappears. Send stops if the plugin shuts down
  during capture, agent discovery or target selection.
- Rendered Git diffs group edits over 250 ms. An edit during a refresh
  triggers an immediate reread and only the current diff is shown. Git blame
  cancels obsolete requests and reuses commit messages when moving between lines.

- In Restricted Mode, notes ask before opening editor application links and refuse editor file targets outside the workspace and remote workspace targets. Responsive images keep local candidates when remote media are filtered.
- Rendered diffs resolve internal note links from the clicked side. External links use the editor’s native webview opener.
- New Mermaid Allow choices in trusted workspaces persist per folder or standalone note. An existing global Allow still applies everywhere. Restricted Mode keeps the global choice.
- A render tree can expand up to 256 note and base embeds. Images and other attachments use no slots.

- Wikilinks can resolve a dotted note name by a trailing part of its path.
  Exact files, existing suffix matches and configured folder notes keep their
  resolution order.
- Renaming a file to a name containing `#`, `|`, `]]` or ending in `]`
  converts affected wikilinks to Markdown when needed. The destination follows
  the link-format setting, includes the file's extension and preserves embed
  parameters. Interior `^` and `[[` stay in wikilinks.
- Quick Switcher, link suggestions, Unlinked mentions in both links views and
  the template picker recognize `.MD` and `.markdown` notes. Quick Switcher
  matches pasted note paths, suppresses Create for existing dotted note names
  and offers Create for a distinct path. Long extensions remain
  visible and searchable in Quick Switcher and link suggestions.
- Backlinks discards stale lookup and scan results after changing or closing
  the active note. Unlinked mentions skips a note that fails to read.
- Vault-wide block suggestions skip failed reads and can retry them on the
  next query.
- Graph completeness uses the vault's partial flag. Complete listings with
  many attachments stay ready, and truncated walks show the partial notice.
- Case-insensitive file lookup still finds a surviving case variant after its
  sibling is deleted.

- Copy Link for Agents and Copy Link for Notes now work in a Mermaid diagram's
  full-screen Inspect view, as on the diagram in the note, from its right-click
  menu and the command palette. Text selected in the view links that label's
  source in the fence (the whole diagram when the selection spans several
  nodes), and with nothing selected they link the whole diagram. Before, the
  view's menu offered neither, and the palette commands copied whatever the
  note behind it had selected, or nothing.
  It works for a diagram in a callout too; a diagram of an embedded note
  offers neither command, since it is not a fence of the note.

- Markdown: the Explorer view called Outgoing Links is now called Forward
  Links, to pair with Backlinks, in its title, its empty-state message and its
  setting descriptions (in Chinese, 正向链接 beside 反向链接). Command, view and
  setting IDs are unchanged, so existing settings and keybindings keep working.

- Fixed: the `obsidianCompat` plugin prepared the vault of the active tab at
  activation, and `activeEditor.note()` also reports a plain text tab, so a
  README restored in VS Code's own text editor started the parser worker and a
  `VaultIndexer` over the workspace at VS Code startup with no Lumiere editor
  open. The plugin now starts one timer (`WARM_UP_DELAY_MS`, 3 s) when it
  starts; when it fires it prepares the note that was active at start and the
  one active then (once each) and follows tab changes from then on. The timer is cancelled with the plugin. This defers the
  indexing out of startup; it does not stop it in a window with no Lumiere
  editor. `editor/opened`, `vault/resolved` and vaults already open still
  prepare at once.
- Fixed: starting `obsidianCompat` with a setting while a Lumiere panel is
  open now prepares that panel's note, so its Obsidian settings apply.

- Fixed: an opening `---` on the first line with no closing `---` or `...`
  line was parsed as one `Frontmatter` node to the end of the note, so Live
  Preview's Properties replaced the whole note with an empty sheet. The
  dialect now reads ahead for the closing line before it consumes any, so an
  unclosed opener falls through to ordinary Markdown (a rule, or the underline
  of a Setext heading) and the note's blocks parse as usual. After an edit
  under an opening `---`, CodeMirror's incremental parse parses the first
  block again unless it is a closed header, so a closing line added further
  down makes frontmatter at once. The Toggle Fold Properties command is
  unchanged.
- Fixed: a closing `---` or `...` line followed by a no-break space (or any
  other blank) closed the header for the editor's parser but not for the
  Properties sheet, which left the note blank and the caret locked. The parser,
  the sheet, the vault index and the caret guard now read the same closing
  line: the fence and any blanks, so a no-break space closes the header, as the
  parser always read it, and its Properties show. An unclosed `---` after a
  byte order mark is a rule, as it is without one. The vault index parses
  notes that open with an unclosed `---`, or a header closed by a no-break
  space, again once after the upgrade, so their headings, links and
  properties count.
- Fixed: Toggle Marp wrote `marp: true---` on one line when `marp:` was the
  last property of the header, which broke the closing fence (it also dropped a
  carriage return and the blank lines after the flag). It now replaces only the
  flag and keeps the line break when inserting it into an empty header.
  Toggling an ordinary `...` header preserves its indexed aliases and tags.
- Fixed: a lone carriage return after the fence ends Properties, keeping YAML
  metadata indexed and the following Markdown editable. Typing below a large
  property value skips searching that value for a fence.
- Fixed: the Marp text-editor redirect recognizes a deck with a no-break
  space after its `...` fence and a later slide separator. Toggle Marp
  changes the flag in the existing header.
- Fixed: the vault indexes YAML aliases and tags across a lone CR, U+2028 or
  U+2029 on either side of the closer. Properties ends at the same fence.
  Body edits reuse that boundary even when a large property's key starts
  with `---` or `...`.

- The extension host no longer bundles `@codemirror/view`,
  `@codemirror/language` and `@codemirror/lang-markdown`. `table-cell.ts`
  imported the parser from the `./dialect` barrel, which re-exports
  `language.ts` (it builds a `Language` when the module runs), and the task
  checkbox handler reaches `table-cell.ts`. It now imports `./dialect/parser`,
  the same parser object, so the production host bundle drops from 1,052,820 to
  886,556 bytes. `scripts/build.mjs` now fails when the host bundle holds
  code from any of the three, and prints the import chain.

- Markdown: a long note no longer redraws every rendered block each time the
  Git change bars refresh a moment after you stop typing. The same holds for
  the change peek, the current-line authorship, a link's target flash and
  source markers, which never change what Live Preview draws.

- Removed: the Explorer's **Vault Search** view and the
  `lumiere.markdown.search.vault` (Search Vault…) and
  `lumiere.markdown.search.clearResults` (Clear Search Results) commands.
  VS Code's Find in Files searches the workspace, and the Tags view lists a tag's
  notes. `query` blocks, with Obsidian's search syntax, are unchanged.
- Added: **Find Tag…** (`lumiere.markdown.tags.find`), on the Tags view's
  title bar and in the palette: type part of a tag to narrow the vault's
  tags, pick one, and choose a note that uses it.

- Fixed: a raw HTML image whose `src` is a path, such as a README's
  `<p align="center"><img src="figures/a.png"></p>`, shows from the note's
  folder as a Markdown image does, instead of as a broken image. A `srcset`
  that names a file no longer hides it.
- Fixed: a raw HTML `<video>`, `<audio>` or `<source>` whose path names a
  file, and a `<video>`'s `poster`, load from the note's folder, with
  the element's own controls and attributes kept.
- Changed: an image's `−`, zoom, `+`, **Fit** and **Inspect** buttons look as
  they do on a Mermaid diagram: separate bordered buttons, Inspect by name
  (`⤢` on an image under 72 px).

- Added: a Mermaid diagram or an image in Live Preview zooms in place from
  25 % to 400 %: `−`, the zoom (click it to reset), `+` and Fit join
  Inspect, and Ctrl or Cmd with the wheel zooms under the pointer. The zoom
  changes the layout width, is kept in the webview for the session only (it
  belongs to the diagram's source or the image's link and written size, so editing a
  diagram's source starts it at the default again), and is never written to
  the file. `lumiere.markdown.diagrams.zoom` sets the zoom diagrams start
  at, applied immediately; images start at 100 %. The selected image's
  `+`, `-` and `0` keys still resize its source. An image zooms from the
  width it shows (including `![alt|120](a.png)` of a smaller picture) and
  keeps that width when the widget is drawn again, and the bar wraps inside
  a narrow image instead of being cut off and stays whole when the image is
  zoomed out.

- Markdown: render standalone Markdown links in Text and List properties as
  clickable links while keeping raw link syntax editable and copyable.

- The note menu's **Copy link to this** is now titled **Copy Link for
  Agents**, to tell it from the new Copy Link for Notes. Its command id and
  its `copyLinkForAgent.target` setting are unchanged.
- New **Copy Link for Notes** in the note's right-click menu, under Copy Link
  for Agents: the selected lines quoted with `>`, a blank line, then a
  Markdown link that reopens them, `[Note, lines 12-18](/notes/Note.md#L12-L18)`
  (`[Note, line 12](…#L12)` for one line). It only copies (no agent chat, no
  setting), also shows with the agent bridge plugin off, asks to save as Copy
  Link for Agents does, and needs the note inside a workspace folder.

- Added: allowed Mermaid renders keep KaTeX MathML in labels. The sanitizer
  strips event handlers, unsafe URLs, `maction`, `annotation-xml`, and style
  elements and attributes inside math. Other renders still drop MathML.
- Fixed: quoted math comparisons on Mermaid paths that sanitize TeX before
  typesetting use `\lt` and `\gt` in the render copy. Before Allow, math spans
  keep their source spelling. Unquoted labels on affected paths need explicit
  TeX commands or quotes around the label. In TeX text mode, use `\textless`
  and `\textgreater`.
- Added: diagrams with label math offer Allow while HTML labels are disabled.

- Added: Inspect views (a Mermaid diagram's or an image's dialog, and the
  Vault Graph) close VS Code's side bars and panel while they are open and
  open the ones that were open again when they finish. The new core plugin
  `inspectLayout` measures the view to tell which parts were open (a
  panel at the bottom changes its height, one at the side its width), keeps
  one record for every open view, and without an answer from the webview
  reopens all three parts. Zen Mode is not used. Known limit: a note in a
  separate window cannot be measured, so the main window's parts stay closed.

- Fixed: Mermaid dropped a quoted label's `<h_t, k_t>` as an unknown HTML tag,
  with HTML labels on or off, and, before Allow, a lone `>` (`k >= 1` read
  `k = 1`). The diagram's source, never the note, now has the `<` and `>`
  inside double-quoted strings written as Mermaid's entity codes `#lt;` and
  `#gt;` before it is drawn, except in HTML tags (`<br/>`, `<b>`, `<a>`,
  `<img>`, `<div>`, lists, tables...) and `$$...$$` spans. Comments, front
  matter, `accTitle:` and `accDescr:` and everything outside quotes are left
  alone. Only the diagram types measured to draw the codes are rewritten;
  sankey, which fails to parse them, and the types not measured keep
  Mermaid's own reading.

- Fixed: Look Up in a note's right-click menu did nothing in a remote window
  (Remote SSH, a dev container), because the extension host there is not
  macOS even when the note is drawn on a Mac. The webview now says whether it
  runs on macOS (a required `mac` field of the `lookUp` request), and the host
  opens the Dictionary app when the note, or the host, is on macOS.

- Markdown: repeated chat links to lines in an open note return to Lumiere
  at the requested line when in-place text-editor reclaim is enabled.

- Changed: the Live Preview selection fills each row's line-height box
  with square corners (it hugged the glyphs with rounded corners), and the
  caret (Vim off, Vim normal, visual and insert) is the character's font
  box high, centred in its row, as in Obsidian. `vim.caretStyle:
  "vscodevim"` keeps the full-line-height caret and leaves the character
  under Vim's visual block untinted. A native caret with Vim off follows
  Obsidian's.
- Changed: the selection takes VS Code's `editor.selectionBackground` and
  `editor.inactiveSelectionBackground`, still drawn in front of the text,
  screen-blended on dark themes and multiplied on light ones. The layer
  blends only with what CodeMirror's scroller paints, so over plain text it
  shows VS Code's colour as it is, and over a code block, inline code or a
  highlight it lightens (darkens) that background instead of vanishing.
  Mermaid labels keep the opaque accent mix, and high-contrast themes the
  accent tint. The `obsidian` Vim caret takes `editorCursor.foreground`
  instead of `button.background`.
- Fixed: changing `vim.caretStyle` redraws the caret and the selection at
  once (the profile is compared on every update), and the caret layer
  clears a variable the new appearance does not set, such as the
  `codemirror` caret colours, instead of keeping the old profile's.

- Fixed: a Vim visual selection whose cursor is on a character Live Preview
  replaces with a widget (a list bullet, task checkbox, inline math, image
  or embed) left that widget untinted; so did one covering a whole table
  with the cursor on its first character. The tint now leaves a character
  to the block cursor only when the cursor is drawn over it.

- Splitting a note just after Cursor Chat or Edit opens its text tab no
  longer closes your split when the handoff ends. If two text tabs open
  during the same step, Lumiere leaves both open.
- Leaving Cursor Edit for another column keeps the keyboard in that column
  while Lumiere closes the Edit tab.
- When Cursor Edit retries in a text tab you already had open, Edit stays
  active there even if the first attempt opened a temporary tab.

- Fixed: a label selected in a rendered Mermaid diagram stayed selected when
  the caret moved. Arrow, Home, End and Page keys were dropped while the
  browser's selection sat in the diagram, and a Vim motion moved the caret
  but the remembered label was put back, so two selections showed at once.
  A caret key now lets the label go first, and any move of the editor's own
  selection forgets it.
- Fixed: right-clicking blank space in a Mermaid diagram still offered Copy
  link to this after the label selection was cleared.

- Fixed: Ctrl/Cmd+C on text selected in a rendered Mermaid diagram copied
  the editor's own, older selection when it held one, and cleared the
  diagram's. Ctrl/Cmd+X cut that older selection, removing text the reader
  was not looking at. CodeMirror never sees a selection inside a rendered
  block, so Copy now takes the browser's selection when both its ends lie in
  one block, and Cut copies it and removes nothing. An empty selection is
  still left to Vim's Ctrl+C and Ctrl+X.

- Fixed: the Cursor Edit-end watcher took any text tab of the note for the
  Edit mirror, so a text tab the reader had in another group kept the Edit
  alive after the mirror closed, and switching to it did not count as leaving.
  It now watches the tab the handoff opened (its claim), as dismiss does. A
  mirror dragged to another group is still left alone: VS Code reports a move
  as separate `opened` and `closed` events, so the new tab cannot be tied to
  the old one without guessing.

- Fixed: **Copy link to this** on text selected in a rendered Mermaid
  diagram copied nothing. CodeMirror ignores a selection inside a widget,
  so `captureSelection` returned its caret (often empty). Opening the
  command palette, or a CodeMirror update, can also clear that typographic
  selection before the command runs. The diagrams plugin now answers
  `editor/projectDiagramSelection`: the selected label's source when it is
  written once in the fence (whitespace ignored, as Mermaid draws a wrapped
  label's lines with no space between), else the diagram's whole source
  (also when the selection touches more than one node, as a mindmap's
  neighbouring lines would otherwise match narrowly), and remembers that
  mapping if the live DOM selection is later cleared, until the reader
  clicks elsewhere. Copy link and agent captures use that projection;
  **Insert Template**, Insert current date/time, **Go to Line** and every
  other command use the editor's real selection and caret. A fence inside a
  blockquote or list item spans every `CodeText` child, so a later-line
  label still maps to its source.

- Fixed: dismissing a Cursor Chat or Edit handoff closed the first text tab
  of the note it found, so an Open as Text tab in another column (with unsaved
  changes) could be closed, or prompt to save, instead of the handoff's own
  mirror. Dismiss now closes only the tab that handoff opened, tracked by
  identity rather than column number, and none at all when Cursor reused a
  text tab the reader had (#982).

- Fixed: since #984 the caret took the selection tint's typographic band
  and stopped short of the line (19 px on a 24 px line in VS Code), unlike
  the built-in block, line and underline carets. It fills the line height
  again; the tint still hugs the glyphs (#1007).

- Fixed: leftover Mermaid Inspect, Copy and Edit chrome stayed visible
  after a typographic selection started in surrounding Live Preview text.
  The toolbar hides when that selection starts, and a later click on the
  diagram can select it again.

- Fixed: a Mermaid flowchart node labeled with a hostname such as
  `mirrors.tencent.com` showed as `mirrors.tencent.c`. Mermaid's 120px
  wrap cap mid-word wrapped the last letters, and trusted HTML labels
  clipped the wrapped line. The wrap cap is wider, and HTML labels no
  longer inherit the note's overflow-wrap, so the full hostname stays
  on one line.

- Fixed: **Keep Marp Deck in Lumiere** did nothing useful when `marp.open`
  was `textEditor`. Commands only looked at the active Lumiere panel, and
  that mode immediately sends a deck to VS Code's text editor, so Keep
  showed "Open a Marp deck to keep it in Lumiere." and never recorded the
  file. Keep, preview, export and toggle now target the note in the active
  text editor as well, and a kept deck stays in Lumiere.

- Fixed: a note opened from Git history (a `git:` URI) said its images
  "could not be found". `vaultHost` and `resourcesHost` took the panel's
  `git:` URI as the note, and VS Code places a `git:` URI in no workspace
  folder, so the note got a loose vault holding only its own folder. Both
  now use the file the URI names (`noteRevision`), the webview may load
  from that file's workspace folder, and an image shows its bytes at the
  note's commit, as the rendered diff does.

- Fixed: selecting a multi-line Mermaid label drew darker stripes where its
  lines meet. Mermaid sets the lines 1.1em apart, closer than the boxes the
  browser highlights, and the see-through selection tint doubled where they
  overlapped. Selection inside a diagram now uses `--selection-solid`, the
  same tint mixed onto the editor background.

- Fixed: selecting text just below a Mermaid diagram revealed the
  diagram's source the first time. In a note shorter than the pane,
  CodeMirror kept the height the diagram reserved while it rendered, so a
  press on the first lines below it landed inside the diagram. Dropping a
  block's reserve now makes CodeMirror read the line heights again.
  (`@codemirror/view` 6.44 fixes this itself but adds a trailing newline
  when you type over a selection that ends at a line start, so it stays on
  6.43.15.)

- Changed: in VS Code and Cursor, **Toggle Live Preview/Source Mode** (and
  the mode in the status bar) opens the note in the built-in text editor, as
  **Toggle Text Editor** does; a note already in Lumiere's Source mode (the
  default mode setting) goes back to Live Preview. DSH and the app keep
  Lumiere's own Source mode.

- Changed: opening a note is calmer. The first-paint snapshot and Live
  Preview's placeholder draw the Properties sheet's own rows (a line scan of
  the frontmatter, no YAML parse), muted, in the sheet's classes, so the
  browser lays them out as it lays out the sheet; the snapshot continues
  below it for any sheet the scan reads exactly, and fades into the editor.
  With no snapshot the gutters' width is reserved until each gutter mounts,
  blocks that features still to load will draw (callouts, tables, math,
  Mermaid, embeds) are empty shells of their estimated height rather than
  raw Markdown, and the sheet, those blocks and the line numbers reveal once
  (100 ms, from partly visible) while the note opens. The caret is not drawn
  inside a block widget, focused or not, and the sheet starts from the height
  its skeleton measured, which stops the line numbers below it moving when it
  mounts. Properties switched off no longer leaves the placeholder in place of
  the frontmatter. A note whose Properties are stored collapsed is drawn as the
  heading alone by the snapshot and the placeholder: the host reads the flag
  from the workspace's storage and repeats it in the `ready` answer
  (`propertiesCollapsed`), and a snapshot drawn for the other state is dropped.
- Fixed: Markdown links had no suggestions. Typing inside `[text](` now lists
  notes and files (`![alt](` too), `[text](progress.md#` that file's headings,
  `[text](progress.md#^` its blocks, and `[text](#` this note's headings,
  filtered by what is typed after them, in the Lumiere editor and in VS Code's
  text editor. The file is found as a click on the link finds it, so among
  `progress.md` notes in many folders the one beside the note answers. Only the
  destination or the fragment is written, with `)` closing the link, and
  `%20`-encoded as new Markdown links are; a leading `/` writes the path from
  the vault root. A `.md` typed after a note's name (`[[progress.md`) no longer
  hides the note from the `[[` list.
- Fixed: text selected in a table cell was drawn in the system's selection
  colour, a saturated blue box, not the note's accent tint.
  CodeMirror's `drawSelection` gives whatever is focused inside the note
  (a table cell's editor, a Properties field, the inline title) the system
  "Highlight" colour with `!important`, which the note's own `::selection`
  rule could not beat. A focused field now takes the tint, and a cell draws
  its selection with the note's layer, so it is rounded, squared at the
  caret and tinted the same in light and dark themes, in Vim's visual mode
  too. The footnote popover sits outside the note and had no selection
  colour of its own; it takes the tint too.
- Fixed: in a heading with inline code, emphasis, strikethrough or a
  highlight in it, a double click on a word selected around the last of those
  instead of the word, and
  Shift-click extended the selection to the wrong place. The boxes that stand
  in for a heading's hidden syntax were zero tall at the line's top edge, so
  CodeMirror's `posAtCoords` took each of them to lie above the pointer and
  answered the last one for every point on the line. They are now one line
  tall with no margin box, so the line is no taller than before.

- Fixed: with line numbers off, the text started 33 px from the left (the
  change bars, a 24 px fold column and padding) but ran to the right edge.
  The fold column narrows to 14 px, and the text keeps as much room on the
  right as the gutters take on the left, the scrollbar included.

- Fixed: in Vim's visual mode the selection tinted the character under the
  block cursor as well, so back on the starting character one character
  still looked selected. The tint now leaves that character to the cursor,
  and the cursor no longer blinks inside a selection.

- Fixed: the selection tinted space that holds no text: the gap above a
  heading, the full editor width beside a narrow table, and a table's hidden
  add-row and add-column buttons. A line's padding (over 2 px) stays
  untinted, and a rendered block is tinted only where it draws something (a
  callout's box, a table's cells, a formula).

- Fixed: a trackpad pinch in the Mermaid inspector zoomed far too fast and
  could not be stopped where wanted: every wheel event, however small, zoomed
  by 15 %. Zoom now follows how far the fingers move (1 % per pixel of
  delta); a mouse wheel notch still zooms by 15 %.

- Fixed: on a slow machine a tweet embedded in a note loaded two or three
  times while the note opened, because the opening renders outlasted the
  frame's 100 ms wait. The frame now also waits for the page to be idle (at
  most 2 s) before it loads.

- Fixed: in a read-only editor the Properties sheet's edits, Enter and
  Shift+Enter list continuation, and the image size keys and Backspace or
  Delete on a selected image no longer change the note (#826). Known gaps: a
  refused list or checkbox edit, and a refused field draft, show no read-only
  message, and a refused list edit says "The properties changed".

- The rendered diff parses each side's reference definitions once, not once
  per block, with byte-identical output (#871).

- Fixed: the list, quote, code-block and checklist commands refuse when any
  caret or selection end in any selection range is in a table, so a secondary
  caret in a table row no longer changes the table. The list, quote,
  code-block, checklist and Insert Callout commands also refuse at the end of
  a table's last row, which the check used to miss, and a selection that runs
  across a table is refused too (#829).

- Fixed: removing a note's last property keeps the note's own `---` block as
  text instead of reading it as the properties. When the body opens with a
  `---` block, a blank line takes the fence's place (#904).

- A Markdown link into a hidden folder, such as
  `[source](/.raw/captured/page.md)`, now previews and embeds its file. A
  click already opened it, but the hover preview said "Resource not found":
  the vault index skips hidden folders, and only the click looked on disk.

- Leaving a note or PDF no longer moves the keyboard focus to restore VS
  Code's Outline. The restore focused the Outline in the main window's side
  bar and then the active editor group, a moment after the reader had left;
  with an editor moved into a new window, and more so over Remote-SSH, it
  could take the focus from the window the reader had just clicked into.

- **Always Update** in the link update prompt still updates the links when
  the setting cannot be saved (a settings file with errors), and a message
  says why. The failed save used to drop every link edit of that rename.

- Text inside a rendered callout (or HTML block) can be selected by
  dragging, and copied, as in reading view. A drag used to collapse into a
  caret at the callout's start, revealing its source, or the selection
  vanished when the mouse was released. A plain click still opens the
  callout's source.

- Jumping to a heading from the Outline, Go to Heading or a link no longer
  flashes another part of the note first. When an image above the heading
  loaded after the jump, one frame showed the note pushed down by the
  image's height, and the next showed the sticky headings of the section
  above; both now settle before the frame is drawn.

- Fixed (Obsidian compliance audit, 2026-11-16):
  - Renaming a note to a name with `'` or `"` no longer breaks the
    frontmatter of notes that link to it from a property. The new link is
    escaped for the value's quoting, and a plain value that cannot hold it
    is written double-quoted. A property link to a name with an apostrophe
    in a single-quoted value (`'[[Bob''s]]'`) now resolves and follows
    renames.
  - With the relative link format, a link written into a folder (by a
    rename, a suggestion or an inserted link) that a root file of the same
    name would capture gets `./` in front (`[[./X]]`, `[x](./X.md)`), so it
    opens the note in that folder instead of the root one. Markdown link
    suggestions get the same check, which ignores case as links do.
  - **Insert Template** merges a template's properties into the note's, as
    Obsidian does, instead of pasting its `---` block into the note: the
    note's values stay, missing properties are added and lists are joined.
    Only the body goes in at the caret. Joining a list the note writes as
    a block list (`- a` lines) adds the new items as `- ` lines and keeps
    its comments, instead of rewriting it as `[a, b]`; an object in both
    lists is written once. A variable that would make the
    template's properties invalid YAML (`title: {{title}}` for a note named
    `[draft] plan`) is written quoted in its value. A template whose
    properties are still not valid YAML gets only its body inserted, never
    its `---` block, and the message names the template; the message about
    a note's invalid properties names the note. Inserting into a note that
    ends at its closing `---` puts the body on a new line instead of
    joining it to the `---`.
  - **Always Update** in the link update prompt now writes
    `lumiere.markdown.linkUpdates.mode: always` to the note's workspace
    folder settings (`.vscode/settings.json`, or the workspace's when the
    note is in no folder) instead of your user settings, so it applies to
    that vault only, as Obsidian keeps `alwaysUpdateLinks` per vault.
    Known limitations: the choice is kept per workspace folder, not per
    vault, so several vaults inside one folder share it; and a user-level
    `always` written by an earlier version is not migrated, so it stays
    (and applies to every vault) until you remove it.
  - Renaming or moving a note or attachment now updates `.canvas` files:
    file nodes follow the file, and links in text nodes are rewritten.
  - A rename no longer skips notes the vault index has not parsed yet (a
    large vault's first start): their text is read and rewritten too, and
    a message names any that could not be read in time. A note or canvas
    that cannot be read or parsed is named in that message too, instead of
    making the whole rename fail and leaving every link unchanged, and the
    message shows even when the prompt is skipped because no other note
    changes. Unparsed notes and canvases share one 20-second reading
    budget across the prompt's count and the rewrite (each note is read
    once), so a rename stays inside VS Code's participant timeout.
  - A property link in a note with Windows (CRLF) line endings is rewritten
    by a rename; the note's frontmatter was also read as body text, and the
    link counted twice was dropped.
  - A note you type in while the rename runs is no longer edited at
    positions computed from its earlier text: it is left as it is and
    named in the "Links … were not updated" warning. Canvases are covered
    too.
  - A callout written with an alias (`[!tldr]`, `[!faq]`) keeps that type in
    its `data-callout` attribute, as Obsidian does, so CSS snippets that
    select `[data-callout="tldr"]` apply. Its icon and colour are still
    those of the main type.
  - Template dates (`{{date:FORMAT}}`, `templates.json` formats) and Bases'
    `format()` write Moment's common tokens: `MMMM` is the month's name
    (it was `1111`), and `MMM`, `dddd`, `ddd`, `Do`, `YY`, `A`/`a`, `h`,
    ISO weeks, `L`/`LL` and `[literal]` text work. A `templates.json`
    format is no longer dropped when it has a token Lumiere cannot write;
    Insert Template names that token instead, and so does a Bases embed
    whose `format("…")` uses one. `Y`, `YYY`, `GGGGG` and Moment's `\`
    escape work, and ISO weeks and the day of the year are right for years
    0 to 99.
  - Embedding a block (`![[Note#^id]]`) whose id is on a list item shows
    the item with its bullet and nested items, not only its text. An id on
    a heading embeds that heading instead of the whole note, and an id
    inside a quote or callout embeds the whole quote instead of a mangled
    piece of it. Ticking a child task in such an embed ticks it in the
    source note, and children indented with a mix of tabs and spaces stay
    nested.
  - A `%%` comment block that spans blank lines or holds headings, lists or
    tables is one comment, as in Obsidian: it is hidden in rendered
    Markdown (embeds, previews, exports), dimmed in Live Preview, and its
    headings no longer appear in the Outline, heading suggestions or
    heading links. Links and tags inside stay indexed, as Obsidian indexes
    them. A `%%` line that nothing closes comments out the rest of the note,
    or of the quote, callout or list item it is in (in the editor too, which
    used to run on past the quote). A `%%` line right below a paragraph
    line starts the comment instead of joining the paragraph, so a closed
    comment there no longer hides the rest of the note; it still closes a
    `%%` the paragraph opened. Text after a comment's closing `%%` on its
    line is shown and its links, tags and block ids are indexed. A `%%` line
    under a nested list item is a comment in the editor as it is in reading
    view.
  - Properties read the vault's `.obsidian/types.json`: a property Obsidian
    types as Text shows as text even when its value is `123`. Lumiere does
    not write `types.json`: a type you change in Lumiere is stored in
    Lumiere only (it wins over `types.json` for that property), and
    Obsidian does not see it.

- Daily Notes is removed: **Open Today's Daily Note**, **Open Previous
  Daily Note** and **Open Next Daily Note** are gone, with the
  `lumiere.markdown.plugins.dailyNotes.enabled`,
  `lumiere.markdown.dailyNotes.folder`, `dailyNotes.dateFormat` and
  `dailyNotes.template` settings, and Lumiere no longer reads
  `.obsidian/daily-notes.json`. Your daily notes stay where they are and
  open like any other note. **Insert Template** and `templates.json` are
  unchanged. VS Code ignores settings no extension declares, so values you
  set for the removed ones do nothing and need no migration.

- **Keep Marp Deck in Workshop** is now **Keep Marp Deck in Lumiere**, and
  the Marp and Outline settings' descriptions name Lumiere instead of
  Workshop, the editor's old name. The command id is unchanged.

- With Vim on and the mode in the VS Code or Cursor status bar, dragging to
  select text no longer scrolls the note on every mouse move, and `gg` and
  `G` keep the caret in view. The closed Vim line under the note was only
  hidden, and the editor still made room for it as if it covered the whole
  note; it is now removed until a prompt or message opens it.

- Fixed (review 2026-11-15):
  - Editing a table no longer deletes cells past the header's column count
    on rows you did not edit.
    Deleting the header, or moving such a row to the top, widens the table
    to that row instead of turning the table into plain text.
  - Pasting, dropping or downloading an image, or saving a sketch, never
    overwrites an existing file of the same name; it takes the next free
    name.
  - Scratch note file names use your local date instead of the UTC date.
  - A formula or code block with a broken character, or a malformed
    `data-math` / `data-source` in raw HTML, no longer stops the rest of the
    note from rendering.
  - Closing the Vault Graph releases the panel's listeners, and clicking a
    node opens its note even while the graph refreshes.
  - Copy Link for Agent puts the passage on the clipboard when VS Code's chat
    opens but refuses it, and stops re-attaching to Codex once the plugin
    stops.
  - Clicking a heading in the Markdown Outline of a CRLF note no longer makes
    the outline ignore the caret for a second.
  - Notes outside the workspace, or whose path differs in letter case on
    Windows and macOS, open from Outline, Backlinks and the graph. Outline
    and Go to Heading say at once when the Links plugin is off for the note,
    and a jump that goes nowhere is logged instead of failing silently.

- OKF support is removed. A folder with an `index.md` and typed notes is no
  longer an OKF bundle, so a Markdown link starting with `/` resolves from
  the vault root everywhere, as in Obsidian: `[x](/wiki/notes/x.md)` from a
  note under `wiki/` opened nothing before. Renaming a note no longer writes
  bundle-absolute links. The graph draws a whole vault (**Choose Vault for
  Graph** replaces the bundle picker), keeps `index.md` and `log.md`, and
  drops the **Conformant only** filter and `sources` edges. `generated` and
  `verified` maps show as Obsidian's Unknown type. The
  `lumiere.markdown.okfCore.bundles` setting is gone.

- With Vim on, the mode (`-- NORMAL --`, `-- INSERT --`, …) shows in the
  VS Code or Cursor status bar instead of a line under the note. That line now
  opens only for a `:`, `/` or `?` prompt or a Vim message.

- A heading link starting with `/` in VS Code's own text editor
  (`[x](/wiki/notes/x.md#flags)`) now opens from the vault root, the
  nearest folder with `.obsidian`, as in Obsidian and in the Lumiere view.
  It used to start at the workspace folder, which missed the note when
  that folder is above the vault.

- The Wiki plugin is removed: no more `.wiki/layout.json` reading, wiki
  page diagnostics, **Copy Wiki Reference for Agent**, **Copy Wiki Bridge
  Envelope**, **Show Wiki Layout** or **Refresh Wiki Diagnostics**. With it
  go **Promote Scratch Note** and **Move Marp Deck Outside Bundle**; **New
  Scratch Note** always uses `lumiere.markdown.scratch.folder`. The bridge
  envelope no longer has a `wiki` field. **Copy link to this** and **Copy
  Bridge Envelope** are unchanged.

- Typing `[[` in VS Code's own text editor now suggests links, as the Lumia
  editor does: `[[Note` lists notes (with aliases), `[[Note#` the note's
  headings, `[[Note#^` its blocks that already have an id, and `[[Note|` keeps
  the note offered while an alias is typed. It uses the same index, ranking and
  insertion text, so the two agree, including with Use Wikilinks off; picking
  an entry finishes the link with `]]`. This is for vaults whose notes open as
  text (`"workbench.editorAssociations": {"*.md": "default"}`). Blocks without
  an id and tags are not suggested there.

- Page preview on hover needs Mod (Cmd or Ctrl) for links rendered in
  tables, callouts and embeds too, as it already did for Live Preview
  wikilinks and as Obsidian's editor does. A plain hover over those links
  popped a preview.

- The graph's **Orphans** toggle means what Obsidian's does: on (the
  default) shows notes with no links, off hides them. The old "only
  orphans" mode is removed, not renamed: the graph has no way to show
  only orphans now. A panel saved with that filter ignores it and opens
  with all notes.

- CSS snippets load only when `.obsidian/appearance.json` lists them in
  `enabledCssSnippets`, as in Obsidian. A vault with no `appearance.json`
  (or no list in it) loaded every `.css` file in `.obsidian/snippets/`.

- Markdown links (`[label](Missing.md)`) inside an embedded note are dimmed
  when they do not resolve, as wikilinks there already were; an embed with
  no wikilink was skipped.

- The rename dialog offers **Always Update**, as Obsidian's does: it
  updates the links and sets `lumiere.markdown.linkUpdates.mode` to
  `always`. The edits are now built after the answer, so a note edited
  while the dialog is open is rewritten as it is then. The dialog counts
  the notes from the vault index instead of rewriting every one of them
  first, so asking does not eat into VS Code's rename-participant timeout.

- Renaming a note waits (up to five seconds) for the vault index to finish
  parsing queued notes before it looks for links to update, so a link
  typed or synced just before the rename is updated too.

- An ambiguous link (`[[x]]` with several `x.md` in the vault) resolves as
  Obsidian resolves it: matches under the note's folder first, then the
  rest, each by shortest path rather than nearest folder. From
  `notes/daily/today.md`, `[[x]]` with `notes/x.md` and `y/x.md` opens
  `y/x.md`. Rename link updates use the same order, so they no longer
  retarget such a link.

- Heading links match the way Obsidian matches them: heading text without
  case, with punctuation such as `/`, `:` and `?` read as spaces, so
  `[[Note#A B]]` reaches `## A/B`. `[[Note#A#B]]` finds a deeper heading B
  after A, not only A's direct child. Block ids (`#^id`) match without case.
- Heading links also accept GitHub's slugs, as written for GitHub or VS Code:
  `[x](Note.md#use-postgres)` reaches `## Use Postgres`, and repeated
  headings are reached with `-1`, `-2`. Obsidian itself opens such links at
  the top of the note. Lumia still writes heading links the Obsidian way.

- Opening a note no longer swaps the sidebar for the Explorer. The first note
  opened in a window (from Search, Quick Open or anywhere else) used to focus
  Markdown Outline, which brought up the Explorer over the Search view you were
  using. Markdown Outline now shows itself where the Explorer is already
  showing, hides VS Code's native Outline when it does, and the native Outline
  comes back when you leave the note only if Lumia hid it. VS Code lists an
  extension's Explorer views collapsed the first time, so expand Markdown
  Outline once; VS Code remembers it.

- **Use Lumia for Markdown in This Workspace** now associates `*.md` and
  `*.markdown` with Lumia itself instead of VS Code's text editor (the route
  from #458, which reclaimed every note into Lumia). VS Code hands a note to
  Lumia directly: a cold open shows the note about 75 ms sooner (no text
  editor tab first). A workspace set up the old way is moved over on
  activation. A Search result still opens with its match selected.

- A Search result, Markdown Outline click, Go to Heading or heading link now
  leaves its target on screen when the note opens or the jump comes soon after
  it: the target is held at the top of the viewport, below the sticky
  headings, while the features that load after the first paint (the sticky
  bar, tables, callouts, line numbers) change the heights around it. Before,
  on a short note the match could land under the sticky bar, and on a long one
  the scroll could stop hundreds of lines short, leaving the match below the
  viewport.

- Notes open faster in VS Code: the page asks for the chunks of the first
  view (Properties, line numbers, tables, callouts, links and the rest of what
  a note shows first) together with the editor script instead of one after
  another, and the editor script itself is one file instead of 55. On a
  small note the features are in place about 50 ms sooner, on a 5,000-line
  note about 70 ms, and on a note with 100 properties about 170 ms.

- Markdown Outline in the app clears its highlighted row when the caret or the
  top line is above the first heading (frontmatter or a preamble), as Obsidian
  does, instead of leaving the last section marked. VS Code's tree view has no
  way to clear a selection, so there the last row stays marked.

- Markdown Outline no longer stays on the row you clicked when you scroll on to
  another section within the second after the click and stop: the last scroll
  position held back during that second is applied when it ends.

- Markdown Outline keeps the heading you jumped to selected after Go to
  Heading, a `[[#Heading]]` link or a sticky-heading click, as it does for an
  outline click. Near the end of the note, where the jump cannot put the
  heading at the top, the section above no longer takes over. Scroll follow
  also reads below the sticky headings and the embedder's top controls, so a
  nested heading just under its pinned parents is the one selected.

- Markdown Outline keeps the caret's section selected when the caret scrolls
  the note: arrowing past the bottom, Page Down, Ctrl+End and find next no
  longer have the section at the top of the viewport take over about 100 ms
  later. Only scrolling the reader does follows the top line.

- Markdown Outline (and Go to Heading / in-note fragment jumps that share
  links `navigate`) put the jumped heading at the **top** of the editor
  viewport, not the vertical centre. The browser still clamps at both ends of
  the note.

- Markdown Outline no longer flashes shut and open while scrolling into a
  section that only needs more rows open: a follow that is superseded mid-way
  (common with reading-position reports) keeps the accordion's open-branch
  model when it did not collapse the tree, so the next follow does not run
  Collapse All. Leaving a chapter still collapses and can still flash, as in
  #485.

- Markdown Outline no longer flashes shut and open after each pause in
  typing: the rows the accordion opened stay open across the refresh an edit
  makes. Follows also change the tree one at a time, so a quick move from one
  chapter to another no longer leaves the first one open.

- Markdown Outline no longer flashes shut and open when the reading position
  moves into a section that has subsections: it collapses the tree only when
  a branch that is open must close (leaving a chapter, or a section with
  subsections), and otherwise just opens the rows it needs.

- Markdown Outline follows scrolling as well as the caret, like a page's
  table of contents: the section being read (the line at the top of the
  editor viewport while scrolling; the caret on selection changes) is
  selected, its parents and subheadings open and every other branch closes.

- Properties: a `tags` list (and any list) shows every item, as Obsidian
  does, instead of three and a **Showing 3 of N** button
  (`properties.listPreviewCount` now defaults to 0, off). `sources` is no
  longer clamped to three lines: it shows up to 300 px and scrolls past
  that. OKF `generated` and `verified` are editable in place, as YAML text
  that reads like any other value, instead of read-only chips; an edit
  keeps the map.

- Lumière is now called Lumia wherever it shows: the editor's name in
  **Reopen Editor With…**, command titles, settings titles and messages.
  Ids (`lumiere.*` commands and settings, the `lumiere.markdown.editor`
  view type) are unchanged.

- Double-clicking a heading in the Markdown Outline goes to that heading
  again. The first click's jump re-applied the accordion, collapsing the
  rows around it, so the second click landed on another heading and went
  there. A click in the outline now leaves the tree as it is.

- Live Preview and the editor parse a note once instead of twice: Live
  Preview now reads CodeMirror's syntax tree. Jumping around a large note no
  longer re-parses 100,000 characters each time (script time over four
  scrollbar jumps in an 835 KB note: about 330-400 -> 90-100 ms).

- Dragging a selection from the start of a heading takes its `#` marks, as
  in Obsidian; the marks were hidden when the drag began, so the selection
  started after them.

- Opening an image or PDF over a note (`code image.png` in a terminal, Quick
  Open, a double-click) opens it again, instead of closing it and inserting
  it into the note. For an Explorer drop without Shift, which VS Code opens
  the same way, a prompt offers **Add to Note**.

- Large notes scroll and take typing faster. On an 835 KB, 30,000-line note
  (Chromium, browser harness): the worst frame when reading on 533 -> 200 ms
  and when scrolling straight after opening 470-670 -> 100-200 ms; script time
  scrolling down 30-50% lower; typing 166 -> 55 ms a key. List lines no
  longer scan the whole note on every screen, footnotes no longer compute
  the note's whole metadata (or parse it whole while it is still loading),
  and a word typed outside headings, footnotes and embeds no longer makes
  sticky scroll, line numbers, footnotes and embeds walk the whole note.

- Table columns resize by dragging their border, in any row, as the
  resize cursor and a guide line show. The handles were a few pixels inside
  the header cells, so pressing the border did nothing. Widths are no longer
  written to the note (Obsidian keeps none): they last while the note is
  open. A `<!-- lumiere-col-widths: … -->` line written before is an
  ordinary comment now, and can be deleted.
- A table in a list item keeps all its rows (they used to end it after the
  header), and editing or resizing it keeps it in the item.

- Dragging a selection out past the top or bottom of a note in VS Code now
  keeps scrolling until the pointer comes back, and selecting on the last
  visible line no longer nudges the note.

- On macOS, **Look Up** in a note's right-click menu opens the word you
  right-clicked in the Dictionary app, as in Lumière PDF. It works whatever
  the trackpad's Look Up gesture is set to.

- Dark Mermaid diagrams use Obsidian's invert of the default palette
  (`invert(100%) hue-rotate(180deg) saturate(1.25)`), including the diagram
  inspector. Light (`vscode-light`, `vscode-high-contrast-light`) stays the
  default Mermaid palette. Flowchart and sequence height reserves no longer
  shrink when the pane is narrower than the diagram.

- Obsidian-style attachments: drop or paste images (including screenshots and
  remote/data images in rich HTML paste) into `files.attachmentFolder` under
  `YYYY-MM-DD HH.mm.ext` names with wikilink / Markdown embeds. Sketch placement
  shares the same core. Import Asset / `assets.path` removed.

- Smoother scrolling through Mermaid diagrams in Live Preview: a diagram
  draws as it comes within a screen of view, as in Obsidian, instead of
  showing its source until you stop scrolling, and the text around it moves
  far less when it draws (its height is guessed from the diagram's shape
  first). Wheel and trackpad scrolling no longer waits for the editor to
  start, and blocks scrolling in and out no longer lay the page out once
  each.

- Ctrl+G Go to Line works in Live Preview / Source again: the chord no longer
  shows VS Code's "Open a text editor first…" on the custom editor (Host GUI
  BH-033).

- With Vim on, Ctrl/Cmd+V pastes and Ctrl/Cmd+C copies a selection again:
  capture-phase ownership runs clipboard paste/copy over vim-core's `<C-v>`
  block-visual and `<C-c>` Esc maps (Host GUI BH-032).

- With Vim on, Ctrl/Cmd+W closes the active editor again: capture-phase
  ownership runs host close over vim-core's `<C-w>` window prefix (Host GUI BH-031).

- Selecting a `|W` wikilink image no longer draws a long caret/selection bar
  below the card: the block paint reserve is released after measure, and the
  caret is hidden while the image is selected (Host GUI BH-007).

- Inline math on a list item's first line renders in Live Preview; it was
  blank, or drawn over the text before it.
- Math that needs MathJax's on-demand glyphs renders offline: `\mathbb`,
  `\mathfrak`, `\mathscr`, `\mathsf`, `\mathtt`, `\ell`, `\Re`, `\perp`,
  `\leadsto`, `\checkmark` and many AMS symbols failed with "dynamic file …
  failed to load", and `\mathcal` and accented letters in `\text` were drawn in
  the wrong font.

- **Keep Marp Deck in Workshop** now uses the command ID
  `markdownWorkshop.marp.keepInWorkshop`. Product copy uses Workshop throughout.

- The heading tree is now **Markdown Outline**, with **Toggle Markdown Outline**
  in the command palette. Existing command IDs, settings and shortcuts stay the same.

- cursorBridge: in Cursor, Cmd/Ctrl+L opens Chat and Cmd/Ctrl+K opens Edit on
  the Live Preview selection (native Cursor apply). A handoff lease suppresses
  reclaim for the whole native Edit session; selection offsets are
  version-checked after warm/open. Disabled bridge restores Insert Link.

- Renamed from Markdown Workbench. The package name is
  `vscode-markdown-workshop`; settings and commands use `markdownWorkshop.*`.
  There is no compatibility alias. The display name stays **Markdown Workshop**
  (Marketplace, custom editor, command category, settings UI title, and other
  user-visible strings).

- Tables: the open cell and rectangular selections draw an inset accent
  selection box again. Opening a cell used to clear `.table-cell-selected`, and
  CSS `outline` was clipped by `.table-scroll` overflow.

First packaged build, for the owner's acceptance testing. Not published.

- Wiki, assets, scratch and Marp plugins, plus a versioned bridge
  envelope (`docs/bridge-envelope.md`). Copy Wiki Reference for Agent and
  Copy Bridge Envelope do not start an agent. Import Asset writes into the
  configured assets folder only when you import. Scratch notes stay outside
  the bundle until Promote Scratch Note. Marp decks preview and export
  through VS Code and Marp for VS Code; a deck inside the wiki bundle is
  not wrapped into a page. Agent PDF Viewer stays a separate extension.

- Opening a target in a note (a Markdown Outline click, a Backlinks entry, a
  same-note `#heading` link or a link from another note) scrolls it to the vertical centre of the editor, as VS Code's Outline and
  Obsidian's do, instead of to the nearest edge; near the start or end of a
  note it stays as close to the centre as the note's scroll range allows.

- Review fixes (round 1): the Copy Link for Agent plugin is now
  `agentBridge` (`markdownWorkshop.plugins.agentBridge.enabled`; the command
  and `markdownWorkshop.copyLinkForAgent.target` keep their names); plugin
  start-up rolls back on failure and shutdown runs in reverse order; Live
  Preview redraws only the blocks an edit or caret move affects; selection
  state reaches the extension in batches. The handoff text format is shared
  with Agent PDF Viewer (`docs/agent-handoff-format.md`).

- Live Preview editor for Markdown, as a custom editor beside VS Code's
  text editor, sharing one document, save and undo.
- Plugins, each with a switch: properties, inline title, links, embeds,
  page preview, tables, callouts, math, diagrams, code blocks, footnotes,
  tasks, tags, suggestions, search query blocks, outline, backlinks,
  outgoing links, quick switcher, word count, link updates on rename,
  folding, line numbers, indentation guides, spellcheck, auto-pairing,
  smart lists, formatting commands, Vim, HTML paste and Copy Link for Agent
  about Selection.
- Vault index that resolves links like Obsidian, with a saved snapshot for
  instant start-up.
- Commands: **Manage Plugins**, **Show Plugin Status** and **Use Markdown
  Workshop for Markdown in This Workspace**.
- Logging to the **Markdown Workshop** output channel;
  `markdownWorkshop.debug.logging` adds debug lines.
- Public API v1 for other extensions: editors, selections, vault queries,
  plugin catalog and states, and external plugins with markers, actions,
  link handlers and code block processors. See API.md.
