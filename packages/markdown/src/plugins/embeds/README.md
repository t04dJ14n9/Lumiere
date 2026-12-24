# Embeds

Transcludes notes, headings and block IDs and displays images, audio and video,
like Obsidian's embeds. A PDF shows one page inline, or, as PDF++ does, a
picture of the box of a page its link names; a local HTML file appears
as a card that opens it in VS Code's Integrated Browser; other attachments appear as cards
that open files. A fenced `base` block is a base written in the note itself, drawn
as its table, cards or list, as in Obsidian.

## How it works

Inline/block renderers use shared rendering, then each embed pass resolves its
placeholders through Resources. Note renders retain the native source identity,
full text and line offsets for links/tasks/footnotes. Media controls, image dialogs,
recovery streams and nested passes are disposed when the owning pass or plugin
stops. Original placeholders are restored and late resource results are ignored.
A note, base or PDF embed far down a long rendered block loads only when it
comes near the screen (`near-viewport.ts`), so a block with many of them
renders the ones the reader can reach first.

An embed's size is its last `|` part and what stands before it is its alt text:
`![[a.png|My caption|300]]` is 300 wide.

An image file of the vault written `….png#invert` (`![[scan.png#invert|300]]`,
`![](scan.png#invert)`) is inverted and its hue turned by 180 degrees on a
dark theme, the dark high-contrast one included, as in Obsidian 1.16 (read in
code): black on white reads white on black and red stays reddish. It works in
the note, callouts, tables and embedded notes; the inspector shows the file's
own colours. Web and data images, video and PDFs are not inverted, and there
is no menu item for it, as on Obsidian's desktop.

In the text for a missing note (no extension, or `.md`) the name is an unresolved
link: Mod-click creates the note, and a plain click reveals the embed's source
like a click beside it. Obsidian opens it on a plain click.

A whole-note embed is titled with the note's base name, above its content, as in
Obsidian; a heading or block embed has no title.

## Bases values

What a base shows is what Obsidian shows (read in Obsidian 1.16.2), so one
`.base` file reads the same in both. The engine is pure code in
`src/markdown/bases`: a property's type comes from its value; each kind of
value (text, number, date, duration, list, object, link, file) has its own
function table, checked by one dispatcher for argument count and type;
`values.ts` holds the kinds, `compare.ts` equality and order (rows are grouped
by that same equality, the group without a value last),
`operators.ts` arithmetic, `duration.ts` calendar durations and their words,
`summaries.ts` the summaries. Some of Obsidian's results surprise and are
kept: a column's Average divides by all rows, empty ones included;
`date("2025-01-31") + "1M"` is 2025-03-03; `!done` on a note without `done`
is empty; `"" == 0` is true. `test/unit/bases` has one table of examples per
kind.

A formula that fails shows a warning mark and the message in its cell, cut to
the cell's width until a click. A filter that fails leaves the file out and says so above the view, as
does a formula or filter that does not parse, whose cells are empty and whose
statements are false. A `.base` that cannot be read says what is wrong.

Cells draw each kind its own way (`base-values.ts`): dates and times as the
reader's Properties date settings show them, without seconds
(`date-display.ts`), links, tags that search, objects as JSON, `image()` from
the vault or an address, `icon()` from the whole Lucide set (built as
`lucide-icons.js` and fetched by the first icon), and `html()` through the note
renderer's sanitizer. Remote pictures need a trusted workspace.

A formula runs on the page's thread, so it stops with a message when it works
too long, makes a text or list over 100,000 long, or nests lists over 100 deep
(`budget.ts`). The work counts what each operator and function goes through,
not only how many there are, and a view has a limit of its own, which grows
with its files, on work and on what its formulas build and keep. A regular
expression that backtracks without end is not stopped.

## Fenced `base` blocks

A fenced `base` block (`base-block.ts`) holds a base's YAML, the same as a
`.base` file's, and Obsidian draws it in place of the code with the note that
holds it as the base's `this` (so `file.hasLink(this.file)` lists the note's
backlinks). VSCodian draws it through the same renderer as a `.base` embed:
when CodeMirror mounts the block, `render/fence` hands the fence to
`mountBaseBlock` (`base-mount.ts`), which loads the Bases runtime and the
panel's snapshot of the notes (`resources.bases`, with the entry of the note
the block is in) together, so a note with no base downloads neither. The
caret in the block, or its Edit button, shows the source. A block inside an
embedded note names that note as `this`. Leading tabs read as four spaces each,
as Obsidian reads them, since YAML refuses tab indentation.

A base lists every file of the vault, as Obsidian 1.16.2 does: notes, images,
PDFs, canvas and `.base` files and any other file, but not excluded ones,
which links and `file()` still find and which can be the base's `this`. A
file that is not a note keeps its extension in `file.name`, has no properties
or tags, and has backlinks. A canvas also has `file.links` (those of its text
cards, then the files of its file cards and group backgrounds) and is a
backlink of what it links or holds. Before drawing, `scope-analysis.ts` reads the
base's filters and formulas for which of those files it could select or look
up, and only then are they asked for (`resources.baseFiles`): a base whose
filters need a tag or a property asks for none, one that needs a link asks for
the canvases alone, and `link("a.png")` for the files of that extension. A file
that a note links is found by its path without being asked for, so links to it
compare and draw alike either way. A picture that a cover, `image()` or
`html()` shows is asked for on its own (`resources.picture`), so it lists no
other files; the rows of a folder that name one picture share the request, and
`image()` and `html()` ask only for a picture's name. A view draws 500
rows at a time, with **Show more** (pressed from the keyboard, focus goes on to
the first row it adds); the result count and the summaries cover every row. In
a sorted view, rows with no value come last in both directions, except that
beside a checkbox they count as unchecked; rows that tie are in the natural
order of their paths, and a sort on a property the base does not have is
ignored. The group of rows with no value is last in both directions, a
checkbox's too. In a list of links, `contains(this.file)` or
`contains(file("…"))` finds a link to the file however it is written, heading
or alias included; `contains(link("…"))` finds a link to the same file and
heading, and `contains("…")` compares the target as written, as in Obsidian;
text functions on a link read its target. `file.name` and `file` are links that
open the file as a link to it does (a note here, a PDF in VSCodian PDF, an
image in VS Code's viewer; Mod-click in a new tab, Mod+Alt-click to the side).
A click anywhere else on a card, outside its links and controls and not ending
a text selection, does the same as one on its title. A cards view's `image`
names a property whose link, path or `image()`, resolved from the row's note as
that note's links are, or web address (in a trusted workspace) is drawn as each
card's cover; a `#rrggbb` text fills the cover with that colour, and a list
gives its first item. `imageFit: contain` and `imageAspectRatio` (height over
width, 1 by default) shape it.

A block embed (`![[Note#^id]]`) shows the block as Obsidian scopes it
(`src/markdown/metadata/block-extract.ts`): an id on a list item shows that
item with its bullet and children, an id inside a quote or callout shows the
whole quote, an id on a heading shows the heading line, and any other id
shows its paragraph, table or the block just above an id on its own line.
A nested item's children lose the item's indentation, counted in columns (a
tab reaches the next multiple of four), so they stay nested; a task ticked
in such an embed is matched to its source line ignoring that indentation.

As in Obsidian 1.12 and earlier (owner request 2026-11-21; 1.13 and later
keep images rendered), the caret or a selection touching an image shows its
source while the note has the focus (an image's buttons and inspector take the
focus without ending that; without it, and under a match of the find bar, the
image is drawn only), by the rule other inline elements follow
(chains of abutting elements included), and the image stays drawn just after
it: below the source line when the embed is alone on its line, after any
list or quote marker (Live Preview's `editingPreview`, as display math),
inline after the source otherwise (a sentence, a task item) (`InlineContext.widgetAfter`, `image-reveal.ts`). An image has no Edit button.
A note, PDF, media or other file embed is shown the same way, as in
Obsidian: its source at the caret and the embed still drawn after it, kept
as it is (not loaded again; a PDF keeps its page and scroll position).
Arrow keys move through a shown source as through a link's. A click selects
the image (as Obsidian 1.13), the caret at its start, so its source shows
too: nothing moves while the button is down (the reveal waits for the
release), and a block image is then scrolled back under the pointer
(`image-click-pin.ts`) so it does not jump under the pointer; an image in
text moves along its line. A double-click does not open the inspector (unlike
Obsidian's); the image's ⤢ button and Space do. It stays outlined. Then `+`/`=` and `-`
resize it in steps of 25 pixels, from the width it shows, up to the width of
the note's text and down to 20 pixels, as in Obsidian (written as `![[a.png|100]]`, or in a Markdown image's alt
text, `![100](a.png)`); `0` removes the size; Space opens the image
inspector (Obsidian lightbox); Enter selects the file name in its source,
and Tab the alias / size segment (as Obsidian's
`editSelectedImageAlias`); Backspace or Delete
removes the embed; Copy and Cut take the embed's source; Escape leaves source edit and re-selects the image
(Obsidian), or clears the outline; a click elsewhere or any edit also lets
it go (`image-selection.ts`, `image-size.ts`). In a read-only editor the size keys and Backspace or Delete change nothing and Cut only copies. While selected, the caret is hidden: the keys resize or edit the image rather than type. With Vim on, those keys still win: a capture-phase keydown runs them before `@replit/codemirror-vim`'s handler (BH-006).

An HTML file (`![[diagram.html]]`, `![alt](/wiki/diagram.html)`, or a fenced
`html-embed` block) is a resource of kind `html`, and a note shows it as a
**card**: the file's name and two buttons, Open and Open as Text (`html-embed.ts`).
Open hands the file to link navigation, which opens it in **VS Code's Integrated
Browser** (`workbench.action.browser.openFile`, which takes the file's URI and
reloads the page as the file changes) when the workspace is trusted and the window
has that command; Restricted Mode opens it as text, and the card says so there.
Open as Text asks link navigation for the text editor (`links.open` with `text`).
The page never runs in the note: community plugins such as Embed HTML draw it in a
frame, but VS Code serves a vault file only to its own webview documents, so a frame
in the editor's page stays blank (checked in VS Code 1.147, 2026-11-22), and a page in
the editor's own document could not be kept apart from the note.
A card reserves the height of an attachment card (`estimated-height.ts`), whatever
size the source writes. It waits until it is near the screen, like a note or PDF
embed. Clicks stay with its buttons; the note's Markdown is edited from the
block's Edit button, as for a PDF.

The syntax of the community plugins is read so that notes written for them show
the card (see "Community plugin compatibility" in docs/PARITY.md): `![[page.html|600x200]]`
(Embed HTML's sizes, and `|x200`, `|-`, `|height: 300px`), `#height=480`, `#gamma`,
and a fenced block of the `html-embed` plugins with `file:` or `path:`, or the path
on its first line alone. Only a vault path counts (`resources` loads nothing else): an address
(`![alt](https://host/page.html)`) is no HTML card, and a block naming one stays code. The file is what is read; the size and the other keys are
read past.

## Files

- `manifest.ts`: enablement and Insert Embed contribution.
- `webview.ts`: renderer, post-processor and command registrations.
- `post-process.ts`: resource resolution, per-kind display and pass lifetime.
- `blocks-drawn-before.ts`: when Embeds starts, draws again the blocks drawn
  before it whose placeholders it never saw (an HTML block's images and media,
  drawn at first paint, before the first-view features load); `blocks-drawn-before.test.ts`.
- `html-media.ts`: gives a raw HTML `<video>`, `<audio>` or `<source>` the
  file its path names (and a `<video>` its `poster`), on the author's
  element, controls included, keeping a `#t=` fragment; a missing file leaves
  it empty with the reason in its title until the host finds it, and a
  changed file loads again, with the pass's embeds; `html-media.test.ts`.
- `near-viewport.ts`: note, base and PDF embeds wait until they are within
  1,500 px of the editor scroller's visible area (an IntersectionObserver
  rooted at the scroller); images, media, web addresses, and embeds outside
  an editor scroller (hover previews) load at once.
- `embed-lives.ts`: what each embed of a pass holds (listeners, teardowns, the file it shows), released when it is shown again or the pass ends.
- `embed-lives.test.ts`: release order and lookup by file.
- `embed-errors.ts`: writing what an embed that cannot be shown says, on the embed or the block that stands in for a Markdown `<img>`, and giving back its own title.
- `missing.ts`: the text an embed that cannot be shown says (`“x.png” could not be found.`, a missing heading, `failed to fetch image` for bytes that did not load, a circular or too deep embed).
- `stand-in.ts`: the `.file-embed` block that takes a failed Markdown `<img>`'s place, since an `<img>` shows no text.
- `resource-cache.ts`: what embeds resolved, so a block rendered again shows its files at once.
- `note.ts`: note/heading/block selection, ancestry and source-line mapping.
- `image.ts`: zoom toolbar, fit/actual sizing, pan and resize controls.
- `image-reveal.ts`: when an embed's source shows, and the embed drawn in its place or just after it.
- `image-selection.ts`: selecting an image by a click, and its keys.
- `image-anchor.ts`: which embed a rendered image shows, from where CodeMirror reports it (a block over its whole line or below it, an image in place of its source or after it, abutting images told apart).
- `image-click-pin.ts`: scrolls a clicked block image back under the pointer once its source shows above it; never against another scroll: it ends at the image's first drawing after the release, and corrects nothing once the note has scrolled since the press, whatever scrolled it.
- `image-size.ts`: an image's written size and the resize steps.
- `image-zoom.ts` / `image-zoom.test.ts`: the zoom buttons and Ctrl or Cmd with the wheel on an image in the note, over the shared zoom code described in the Diagrams README. View only: it never writes the source or the size keys' size.
- `image-zoom-key.ts` / `image-zoom-key.test.ts`: what an image's zoom is kept under, the file its link resolved to (`data-file`, set when it is drawn) and its written size, whatever widget draws it.
- `pass-images.ts` / `pass-images.test.ts`: finds the image's owning pass on interaction and restores a zoomed key's zoom on remount, also for an image drawn again off screen; when a key leaves 100 %, sets up its other drawings so they show the zoom too. A fresh note mounts Inspect alone, with no zoom listener or extra image-load measure.
- `estimated-height.ts`: CodeMirror height-map reserve for off-viewport remounts (inline embeds use `persistent` decorations so the reserve stays outside the viewport).
- `image-dialog.ts`: inspector dialog, remembered scale and focus lifetime. Like the diagram inspector, it announces when it opens and closes (`src/webview/ui/inspect-view.ts`) so VS Code's side bars and panel are closed while it is open.
- `image-selection-keys.ts`: maps a key press to a selected image's key (`+`, `-`, `0`, …).
- `image-resize-corner.ts`: the resize corner drawn on a selected image (visual only; resizing stays on the keys).
- `embed-actions.ts`: the `.embed-actions` bar around an image's inspect control.
- `clicks.ts`: what a click on an embed does: a note embed selects its source, an image leaves the caret alone.
- `pdf-documents.ts`: a PDF fetched and opened once for every embed that shows it; an embed's page turns.
- `pdf-engine.ts`: EmbedPDF's engine on the editor's thread, and a page, or a box of one, rendered from an open document.
- `pdf-subpath.ts`: what a PDF embed's `#…` says, and what its Open PDF opens; pure.
- `media-embed.ts`: an audio or video embed's player.
- `pdf-mount.ts`: whether an embed is a page or a box, and the size written on it.
- `pdf-crop.ts`: the picture of a box (`rect=`, `viewrect=`).
- `pdf-embed.ts`: the inline PDF viewer (`#page=` and `#height=` subpaths, page rendering through EmbedPDF, the Open button).
- `html-embed.ts`: the card of an HTML file: its name, Open and Open as Text.
- `html-embed-source.ts`: the file an embed's, a Markdown image's or a block's source names; pure.
- `html-embed-block.ts`: a fenced `html-embed` block that names a file into the embed placeholder.
- `base-embed.ts`: renders an embedded `.base` file's selected view (table, cards or list).
- `base-embed-table.ts`: the table view, with its group rows and summary rows.
- `base-embed-views.ts`: the cards and list views, and a row's cells.
- `base-values.ts`: each kind of value as an element, and the pictures of the vault it shows.
- `base-links.ts`: the links and controls a base draws, and what a click on one does.
- `base-embed-covers.ts`: the covers of a cards view.
- `base-embed-pages.ts`: the rows drawn at a time, and **Show more**.
- `base-mount.ts`: loads the Bases runtime (`base-embed.ts`) with the first base shown, so notes with no base never download it; `base-embed-lazy.test.ts`. Also draws a fenced `base` block, with the vault's notes and its note as `this`, and asks for the other files a base needs.
- `base-block.ts`: the Live Preview block and `render/fence` listener for fenced `base` blocks; `test/unit/embeds/base-block.test.ts`.
- `webm.ts`: WebM parsing/recovery exports.
- `webm-stream.ts`: EBML metadata, streaming boundaries and block time ordering.
- `media-recovery.ts`: recovery fetch, header identification and streaming lifetime.
- `media-source.ts`: MediaSource opening, append cleanup and Opus-preroll start.
- `budget.ts`: shares admission slots between a render and its nested embeds.
- `note.test.ts`: fragment, source-offset and circular-embed units.
- `image.test.ts`: saved-scale validation and zoom key units.
- `webm.test.ts`: real codec fixtures, stream ordering and invalid/truncated data.
- `test/unit/embeds/html-embed.test.ts`, `html-embed-source.test.ts`, `html-fake-dom.ts`: the card for every syntax and workspace trust (no frame, script or address), the buttons, the block conversion, the reserved height.
- `estimated-height.test.ts`: height reserves for sized, unsized and note embeds.
- `missing.test.ts`: the text shown for missing files, headings and blocks.
- `image-selection-keys.test.ts`, `image-resize-corner.test.ts`, `embed-actions.test.ts`: selected-image keys and chrome.
- `image-anchor.test.ts`: an image alone on a line with trailing spaces, and abutting images, are found where they are drawn; images in rendered callouts, tables and HTML blocks are not image embeds.
- `image-click-pin.test.ts`: a clicked block image keeps its place once its source shows, an edit during the press included; `test/unit/embeds/image-reveal.test.ts`: reveal, placement, focus, chains, selections, the click's press, resizing and arrows with the source shown.
- `open-intent.test.ts`: wiki embeds carry `data-wiki`, Markdown images do not.
- `wide-block.test.ts`: image width and horizontal scrolling in Live Preview.
- `embeds.css`: embeds and the image inspector, bundled through
  `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `commands`, `livePreview`, `render`, `resources` and `rpc`;
provides no services. Listens to `render/postProcess`; to `render/fence`,
for fenced `base` blocks; to
`resources/changed`, which drops the resources it resolved; and to
`resources/found`, which loads again, in place, every embed that said its file
could not be found; and to `resources/modified`, which loads again, in place,
every embed showing a file that changed (what it showed stays until the new
version replaces it). Emits `render/changed` once when it starts, only if a
block drawn before it holds a placeholder (`blocks-drawn-before.ts`).
Uses Links RPC to open an embedded target. `vscodian.markdown.plugins.embeds.enabled`
defaults to true. Insert Embed has no default keybinding. Remote media follows
workspace trust from Render (`render.trusted`, anything else is untrusted), and so does the note an HTML card shows in Restricted Mode. A link Online Videos draws (a tweet's frame, or its card in an untrusted workspace) reserves the height that plugin claims through `render/claimedHeight` (none when the plugin is off) so off-viewport remounts keep that height, and an inline embed of such a link is drawn again when the claim changes. Any other remote link, a removed Online Videos site included, is a remote image: `failed to fetch image` when it is not one. Note embeds reserve a multi-paragraph floor and remember painted height across off-viewport remounts (`estimated-height.ts`).

## Limits and differences from Obsidian

One render tree shares a limit of 256 note and base embeds, including those inside nested notes. Images and other attachments use no slots; nor do fenced `base` blocks.

There is no search box, filter button, formula editor, summary menu or export.
`format()` writes dates in VS Code's display language, as a new note's template
does (`markdown/moment-format.ts`). A regular expression that backtracks for
very long is not stopped.

A fenced `base` block shows what a `.base` embed shows (views to switch, the
result count, column sorting), not Obsidian's whole toolbar. Obsidian writes
a change made in that toolbar back into the block's YAML; VSCodian keeps a
sort or view switch in the drawn view only, and the block's text is changed
only by editing it. A canvas's links are read for bases only, from the saved file:
the backlinks panel and the graph do not show them. Note property cells are
not editable. A file under a hidden folder or `node_modules`, or hidden by VS
Code's `files.exclude`, is in no base. The block reads the vault's files as they were when it was
drawn: it is drawn again when its text changes or the note is drawn again,
not when another note changes, where Obsidian's updates as the vault does.
Cycles and ancestry depth of twelve are refused, and the embed says which (“A” embeds
itself, so it is not shown again.); what Obsidian says is not measured. Local files remain host-contained;
remote media requires a trusted workspace. A PDF embed draws one page (`#page=`,
`#height=`) with page buttons rather than Obsidian's full PDF viewer (a
scrolling viewer with its toolbar inside the note); its Open
button opens the PDF in VSCodian PDF at that page, which is where the full
viewer is. The viewer is not embedded (DESIGN §1): it is VSCodian PDF's
React interface over PDFium in a worker, in its own editor; a note's page
allows no worker, and loading that interface into every note that embeds a
PDF would weigh on opening notes, which the quality budgets hold.

`![[paper.pdf]]` and `![alt](paper.pdf)` are the same embed. Open PDF opens
the whole place the link names (page, passage, `selection`, `rect`) while the
embed shows that page, else the page shown.

With `page=` and `rect=left,bottom,right,top` (PDF++'s: the PDF's own
coordinates, y up) or `viewrect=left,top,width,height` (VSCodian PDF's: from
the page's top left), the embed is a picture of that box, turned as the page
is, as wide as `width=`, `|300` or the note's line, drawn at the screen's
pixel ratio and again when a wider note or a zoom needs many more pixels. A
click does nothing, as on an image; a double-click, or the Open PDF button shown
on hover (below a small picture), opens the PDF at the box; a box off its page
says so and keeps the button; the block's Edit button or the caret shows its source. It is drawn on
white paper in every theme, as the page embed is (`vscodian.pdf.pageColors` is
the PDF viewer's alone). `annotation=` in such a link is not followed: the box
written is drawn. Unlike PDF++, a box cannot be resized with the image keys.

Embeds of one PDF fetch
and open it once (`pdf-documents.ts`), and a page turn only renders the page
of that open document. The bytes go once the engine has opened them; the
document closes with the last embed of it. Rendering still runs in the
editor's own thread: its page allows no worker (no `worker-src`), so a large
page at a high zoom can hold up typing while it draws. WebM recovery supports VP8/VP9 and Opus/Vorbis when the host
MediaSource supports them. Visual and playback parity await owner comparison. Images show their source at the caret as Obsidian 1.12 did, not as 1.13+ (owner request 2026-11-21; docs/OBSIDIAN_REVEAL_RULES.md, "Intentional divergence: images"). The scroll that keeps a clicked block image under the pointer needs room to scroll, and may leave its source line above the top of the pane. An image's `−`, zoom, `+`, **Fit** and **Inspect** look as they do on a Mermaid diagram (bordered, muted buttons, Inspect by name), floating over the image's top-right corner; an image under 72 px shows Inspect as `⤢`. Obsidian draws them as one frosted bar. While an image's inspector is open, VS Code's primary and secondary side bars and panel are closed and come back when it closes, however it closes ([Inspect layout](../inspectLayout/README.md)).

An image in a Live Preview block or line can be zoomed in place, from 25 % to 400 %: `−`, the
zoom (click it for 100 %), `+` and **Fit** sit in that bar to the left of Inspect, and
Ctrl or Cmd with the wheel (or a pinch) zooms where the pointer is; a plain wheel still scrolls
the note. The zoom multiplies the width the image shows at 100 %, however its size came
about (`|300`, `![alt|300](a.png)`, its own, the column): that width is measured once, when the
reader first leaves 100 %, kept with the zoom in the note's store while the image stays zoomed
(so a widget drawn again, after scrolling away and back, is zoomed from the same width and does
not jump) and forgotten on return to 100 %, so a later resize is measured again. Nothing is read
while the note is drawn: an image drawn with a zoom set that was never measured uses the width
written in its source, else its own. Nothing is animated, and an image at 100 % is drawn exactly
as before with no layout read. The zoom belongs to the file the image's link resolved to and its
written size, as a diagram's belongs to its source (the same relative link in notes in two
folders names two files): two images of one file with the same written size show the same
zoom, whichever one is zoomed, and keep it when CodeMirror, a sorted table or a revealed callout draws them
with other DOM; a different written size is another zoom. Two such images drawn at different
widths at 100 % (one in a narrow table cell) share the width kept for drawing them again.
The zoom changes the layout width (the height follows): its box is as wide as the image, up to
the column, and what is wider than the column scrolls sideways inside that box. It lasts until the note
closes, in the webview's memory only (never written to the file), is kept when the image is
drawn again, and resets when its written dimensions change. Images always
start at 100 % (the `vscodian.markdown.diagrams.zoom` setting is for diagrams). It is not
the selected image's `+`, `-` and `0` keys, which still write the size into the source and
read the size the image now shows, so after zooming they resize from the zoomed width
(`|200` shown at 200 % becomes `|425`); `+` leaves an image zoomed past the column as it is
rather than shrink it. A size key ends the image at the size it writes: it resets the zoom of
the key it writes to, so a zoomed `|200` stepped back to 200 is drawn at 200 px, and another
drawing of that file at that size goes back to 100 % with it.
Limits: **Fit** is 100 %, since an image already shrinks to the column; a written height
(`|300x200`) gives way to the image's own proportions while it is zoomed; the
buttons scroll with a zoomed image inside its box; the bar wraps inside a narrow image
(rows, right-aligned, so none of it runs out of the image); whether the buttons show is
decided at 100 %: an image under 100 px wide or 80 px high there shows Inspect alone at every
zoom (a small image under 72 px keeps Obsidian's smaller bar), though the wheel still zooms
it, and one that has the buttons keeps them zoomed out, where its box keeps at least 100 by
88 px (blank beside or under a smaller image) so the bar stays whole and clickable. Those
sizes are for a 16 px note font: the bar is sized in em, so they grow with a larger font
(250 by 200 px at 40 px), read from the image's line each time its bar is sized (when its
buttons are set up, and on each zoom), so after a font change an image nobody zooms keeps
the bar it had until it is drawn again; and
a hover preview has no zoom. As
with diagrams, the first wheel event of a Ctrl or Cmd gesture cannot be cancelled.

An HTML file is a card, not the page: no live page appears in a note, whatever
the syntax, unlike Embed HTML, HTML Embed, Local HTML Embed and HTML Widget Embed,
which embed it. The size options, `#id`, `mode=extract` and an `html-embed` block's
`height:` and `width:` are read and have no effect. Remote pages
(`![[https://host/page.html]]`) are not HTML cards: they stay what they were. A hover
preview of an HTML link says the file is an attachment to open.
