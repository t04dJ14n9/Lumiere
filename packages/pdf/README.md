# VSCodian PDF

[![CI](https://github.com/t04dJ14n9/VSCodian/actions/workflows/ci.yml/badge.svg)](https://github.com/t04dJ14n9/VSCodian/actions/workflows/ci.yml)

A VSCodian PDF viewer for VS Code and Cursor, built on [EmbedPDF](https://www.embedpdf.com/)
3 and its PDFium engine. Select text and choose **Copy Link for Agents**: the
clipboard gets an `@papers/a.pdf#page=3` locator and the quoted text (a long
selection: the locator alone, naming the passage), ready to paste into an
agent chat. Opening the PDF paints **backlink overlays**
from vault Markdown links to it (`[label](papers/a.pdf#page=3:~:text=…)`). Right-click
selected text to **Highlight**, **Underline**, **Strikeout** or **Squiggly** it; the marks
never change the PDF: they are kept in the workspace's `.vscodian/pdf-annotations/`. Region / box selection
is opt-in (`vscodian.pdf.regions.enabled`, default off).

## Features

- **Viewer.** Single pages or two-page spreads (1–2, 3–4, or a cover alone
  followed by 2–3, 4–5), continuous or page-by-page scrolling, vertical and
  horizontal reading, page and zoom controls, fit width, fit page and actual size (100%),
  Ctrl/⌘+wheel and pinch zoom around the pointer (a wheel notch zooms by 1.2),
  find in PDF (⌘F / Ctrl+F), internal links and web links.
  When the file changes on disk (a rebuilt paper), the viewer reloads at the
  same page and zoom; a touch or sync that leaves its bytes as they were
  reloads nothing. The file is read and hashed once per change for every
  pane that shows it. A PDF over 512 MB is not opened, and VSCodian says so
  ([Large PDFs](docs/large-pdfs.md)). Annotations made while it reloads are kept with the
  version they were made on. A PDF deleted on disk keeps showing as it was,
  and VSCodian says it can no longer read it.
  A password-protected PDF asks for its password in the viewer; the password
  stays in the viewer and is never kept, so each open asks again. A damaged
  file, or one that is not a PDF, says so at once. If the PDF engine stops
  working once the PDF is open (its worker fails, or PDFium crashes), the
  viewer says so and offers **Reload**, which starts a new engine at the
  same page, instead of leaving pages that never draw.
- **Where a link goes.** Rest the pointer on a link inside the PDF (a
  citation, "Figure 3", "Section 2") to see that place in a card with its page
  number: a picture of the page from a little above the target, as wide as the
  text (the column the link points into where the page is set in two columns
  there; the whole page where there is little text) and a quarter page high, in
  the pages' colours. It is made small enough to sit above or below the link.
  It opens like a note's card; moving away, any key, scrolling, a press or a
  change of the page colours closes it. A click still follows the link, and
  Back returns. Web links have no card.
- **View controls.** A View picker in the editor title/status bar selects zoom, layout,
  scrolling mode and direction. Saved choices and reading position return
  when a PDF reopens (the place is kept two seconds after the view stops
  moving, for the 500 PDFs read most recently). Next/previous moves by spreads in two-page layouts;
  go to page opens its containing spread, and fit modes measure the whole spread.
  Smooth scrolling follows `editor.smoothScrolling`,
  with a PDF setting to override it, and respects reduced motion. A trackpad
  gesture that is nearly straight up and down or sideways pans along that
  one axis, which matters most when zoomed in; a diagonal one still pans
  freely, and pinches and Ctrl/⌘ wheels are untouched. It follows
  `editor.scrollPredominantAxis` (on by default), and `@workshop/scroll`'s
  `AxisLock` decides it once per gesture, as in the Markdown editor. See
  [View controls](docs/view-controls.md) for settings, commands and native
  EmbedPDF support.
- **Controls in VS Code's own UI.** The viewer has no toolbar of
  its own: find, zoom, fit and the selection tool are buttons in the editor
  title bar, and the page, zoom and **View** are in the status bar. Click **Page 4 / 15**
  to go to a page, or the zoom to pick one (or type one, such as `140`). See
  [Toolbar and shortcuts](#toolbar-and-shortcuts).
- **Select Region tool (opt-in).** Off by default. Turn on
  `vscodian.pdf.regions.enabled` to draw a region even over text (a paragraph
  with its equation, a table with its caption); Escape puts the tool down.
  When off, empty-page drag pans the view in continuous scrolling. In
  page-by-page scrolling, a mouse or pen blank-page drag that travels 60 CSS
  pixels of the viewer (Stage viewport / EmbedPDF screen px, not PDF points;
  the same at every zoom) turns the page. Touch keeps the Stage's native
  one-finger pan, fling, double-tap and pinch: this handler does not claim
  touch contacts. A drag over text or a page whose text geometry is not ready
  stays with text selection or Stage pan. Device touch is not GUI-verified
  here. Select Region is hidden.
- **Selections run past the screen.** A text-selection drag held at the
  viewer's leading or trailing edge scrolls the view and the selection
  follows; in page-by-page scrolling the page scrolls to its end and then
  turns after a short hold (`selection-edge-scroll.ts`). The edge holds
  only once the pointer has been away from it (or past it), so a drag that
  starts on text at the edge selects as before. The loop runs only while a
  drag holds an edge, and ends when the pointer is released, cancelled, comes
  back without a button, or focus leaves the viewer. Going back a page lands
  at its end, where the drag goes on reading (Previous Page lands at its
  start). A pointer held past the end of a page's text (in a margin, or
  below a page shorter than the viewer) takes the selection to the end of
  that page's text, or its start at the top edge, as an editor does, so a
  selection carried over several pages by page turns ends where it should.
  Scrolling is by time, so it is as fast at 120 Hz as at 60 Hz.
  Held on, it keeps going, over as many pages as the selection needs, with
  no limit per pointer event. Limit: VS Code sends the viewer nothing once
  the pointer is outside its iframe, so a button released there is not
  seen, and the scroll goes on until the pointer returns (its first move
  with no button ends the drag), focus leaves the viewer, or the document
  ends. That is the accepted price of letting a still hold run over several
  pages.
- **Passage highlights = vault Markdown.** A note's Markdown link, in its
  text or as a property's whole value, to
  `papers/a.pdf#page=N:~:text=…` is a passage highlight (the standard
  `prefix-,start,end,-suffix` parts are understood, as a browser's Copy link
  to highlight writes them): the viewer paints
  **backlink overlays** from those links. Rest the pointer on one and a card
  shows what each note says there: its name, and the paragraph, list item,
  table row, quote, callout, heading or property that holds the link (unsaved
  text included; the note's own quote of the passage is left out). Click an
  entry to open that note at the link. A click on the overlay opens the note
  when there is one link, and the card when there are several; notes open in
  VSCodian, beside the PDF or in the editor group that already has them.
  Over an annotation of yours that has a note, the overlay's card shows; the
  note is on its note icon. Del ignores overlays.
  **Copy Link for Notes** writes such a link for
  a selection. The notes that link to the PDF in front, page-only links
  included, are listed by VSCodian's **Backlinks** view (in the VSCodian side
  bar, on by default; its status bar count follows the PDF tab too).
  **Copy Link for Agents** copies an `@` locator for agents, not such a link.
  See [CAPABILITIES.md](CAPABILITIES.md).
- **Links written by Obsidian and PDF++** highlight and open the same place:
  `#page=3&selection=4,0,5,20` (the text), `&rect=left,bottom,right,top`
  (a box in the PDF's own coordinates), `&annotation=123R` (an annotation in
  the file), with PDF++'s `&color=`. `&viewrect=` is a box too. A box is drawn
  as a dashed outline. A link that names several of these is taken at the first
  found: the passage (`:~:text=`), `selection`, `annotation`, `rect`,
  `viewrect`. A box is cut at the page's edge. A link that needs PDF.js
  to be found holds back no other highlight on its page.
- **Annotate from the context menu.** There is no Annotate mode or button.
  Select text and right-click: **Highlight**, **Underline**, **Strikeout**
  or **Squiggly**, side by side, then **Highlight with Note**; **Copy Link for
  Agents** hands the selection to an agent. The keys are Preview's: ⌃⌘H
  highlights, ⌃⌘U underlines and ⌃⌘S strikes out the selected text
  (Ctrl+Alt+H / U / S on Windows and Linux). Right-click one of your marks
  for **Edit Note…**, **Change Color** ▸ (six colours; new highlights take the
  last one picked) and **Delete Annotation**; **Copy Link for Agents** then
  hands the mark to an agent. A click never selects, moves or deletes a
  mark, and the PDF's own annotations do not answer the menu.
- **Notes on marks, in Markdown.** Rest the pointer on a mark with a note
  (or on the small note icon by its corner) and the note shows under it,
  rendered as Markdown, in a card drawn like VS Code's own hovers; a left
  click on the note icon shows it at once, and it stays while the pointer is
  on the icon or the card. Links in it open in the browser (web and mail
  links only); raw HTML stays text and images are not loaded. **Edit
  Note…**, **Highlight with Note** or the card's Edit button turn the card
  into a field to write in: ⌘Enter / Ctrl+Enter or a click elsewhere keeps
  the note, Escape leaves it as it was, and an emptied note is removed.
  Notes are kept with the mark (its `contents`), so Save Annotations into
  This PDF and Export Annotated Copy… carry them; other PDF readers show the
  Markdown as plain text. The PDF's own annotations show their notes
  read-only.
- **Annotations never change the PDF.** Marks are kept in
  `.vscodian/pdf-annotations/<sha256>.json` in the PDF's workspace folder
  (`~/.vscodian/…` for a PDF outside every folder), named by the PDF's
  SHA-256. `vscodian.pdf.annotations.folder` puts them elsewhere: another
  workspace-relative folder, `~/…`, or an absolute path. The PDF's bytes, and so the hash a vault records for an immutable
  source, stay as they are. The same PDF anywhere (in `inbox/`, then
  captured into `.raw/`) shows the same annotations, and a renamed or moved
  copy keeps them. The file is an EmbedPDF annotation bundle
  (`embedpdf/annotations`).
  - **The same PDF in two panes or windows.** Each pane sends the host the marks it
    added, changed or deleted as soon as it has them, without waiting for the
    save before. The host applies them in the order they were sent to the
    latest annotation file, whether or not the tab is still open, and sends the
    result to all panes showing the PDF. Saves that arrive while the file is
    being written go into the next write together. If a write fails, it is
    tried again with the saves that came meanwhile; with none, the pane keeps
    its edits for the next save or **Retry**. A note still in its field when
    the tab closes or the webview reloads is written too. Edits awaiting a save
    remain visible. A pane in another VS Code window watches the
    annotation file and shows the change when it lands on disk, merged with
    the marks it has not saved yet (a local annotation file only: a remote
    or virtual one shows it when the PDF is reopened). A mark changed in
    two panes at once keeps the last save's version. A mark another pane or
    window changes or deletes empties this pane's Undo and Redo, which would
    otherwise take that change back.
  - **VSCodian PDF: Save Annotations into This PDF** writes them into the file after
    you confirm (its SHA-256 changes). It refuses PDFs in
    `vscodian.pdf.annotations.protectedFolders` (default `[".raw"]`). The
    extension writes the PDF only for a save this command (or its Retry)
    asked the viewer for, and checks the protected folders again just
    before writing, for the path and for the file a symbolic link leads to.
  - **VSCodian PDF: Export Annotated Copy…** writes a new PDF with them, for sharing.
    It never replaces a file: a destination that already exists (a symbolic
    link to one included) or lies in a protected folder is refused, so choose
    a new name.
  - Annotations a PDF already holds show as usual; a change to one is kept
    only by saving into the PDF, and VSCodian says so the first time.
- **The Outline in the VSCodian side bar.** The PDF's bookmarks are the rows of the
  one Outline view that shows the note's headings or the PDF's bookmarks, whichever
  is in front; click an entry to open its page. The title bar offers **Expand All**
  and **Collapse All**. **Follow Cursor** (on by default; toggle it in the **…**
  menu) selects the bookmark for the current page and reading position as you
  scroll, without moving focus, like a page's table of contents: that
  bookmark's parents and its own sub-bookmarks are open and every other
  branch is closed. A click on a bookmark leaves the tree as it is, so a
  double-click's second click hits the same row. This choice is saved as
  `vscodian.pdf.outline.followCursor`.
  The Outline is a view of the VSCodian activity-bar container, which is always
  there: it shows the PDF in front and, with a code file in front, says what it
  waits for. It is the one Outline the Markdown side also uses, so there is no
  separate PDF Outline view. Opening or leaving a PDF never changes which side bar is shown
  (from Search or Quick Open, Search stays) and never touches the Explorer or
  VS Code's native **Outline**.
- **Side panel.** A panel inside the viewer, hidden until you turn it on,
  with Thumbnails, Outline and Annotations, for a PDF in a floating
  window, which has no side bar. See [Side panel](#side-panel).
- **Section links from notes.** In a Markdown note in VSCodian, typing
  `[[paper.pdf#` lists the PDF's bookmarks; typing more filters them, and
  picking one inserts `[[paper.pdf#page=5|Methods]]` (or
  `[Methods](paper.pdf#page=5)` with wikilinks off). The extension reads the
  bookmarks with its own PDFium, started on the first request, from PDFs up to
  200 MB, and rereads a PDF only when it changes.
- **Copy Link for Agents.** Right-click the PDF (or run **VSCodian PDF: Copy Link for
  Agents**). With text selected, the clipboard gets the page's `@` locator, a
  blank line, the quoted text and a newline:

  ```text
  @papers/paper.pdf#page=3

  > selected text
  ```

  A selection over 1,000 characters is not quoted: the locator alone, naming
  the passage by its first and last words
  (`@papers/paper.pdf#page=3:~:text=First%20words,last%20words`).
  With nothing selected, it copies the reading page's locator:
  `@papers/paper.pdf#page=N`. Clipboard only — it does
  **not** open agent chat. ⌘C / Ctrl+C still copies plain selected text,
  with its line and paragraph breaks.
  `vscodian.pdf.copyLinkForAgent.target` only chooses where **Send IDE
  Context to Agent…** goes. Region `viewrect=` locators appear only when
  `vscodian.pdf.regions.enabled` is on. Contract:
  `packages/agents/docs/agent-handoff-format.md`.

- **Copy Link for Notes.** The right-click menu's next item, for writing
  your own notes rather than prompting an agent. With text selected (or on one
  of your text marks) the clipboard gets the quote and a Markdown link a note
  can follow; with nothing selected, the reading page's link alone. **Copy Link
  for Notes in Color** does the same with a highlight color (Yellow, Red, Note,
  Important, or any name in `vscodian.pdf.linkColors`), as PDF++ does in
  Obsidian. See "What Copy Link for Notes puts on the clipboard" below.
  Clipboard only: it never opens an agent chat. The path is the PDF's path in
  its vault behind a leading `/`, which VSCodian's Markdown resolves from the
  vault root. The vault is the nearest folder, from the PDF's own up to its
  workspace folder, that holds a `.obsidian` folder; with none, it is the
  workspace folder, so a vault nested below the workspace folder gets a link
  that opens. The PDF must be inside a workspace folder (outside one, it says
  so and copies nothing). Only the default `.obsidian` marker is looked for,
  not a changed `vscodian.markdown.vault.rootMarkers`, and nothing checks that
  the note you paste into is in the same vault.

- **Add Quote to Note** (Ctrl+Alt+Enter, macOS ⌃⌘Return; also in the menu and
  the command palette) puts the same text straight into the Markdown note you
  used last, in VSCodian or in a text editor, whether or not it is showing,
  and goes there with the cursor under the text. On a line with text it starts
  a new paragraph after it; in a table, fenced code or display math it goes
  after the whole block (above a fence that is never closed). It is one undo
  step, keeps the note's line ends and never writes inside the properties. When you have used no note, or closed
  the one you used last, nothing is written: the text goes to the clipboard
  and a message says so.

- **One PDF, one tab.** A link followed from a note (the editor, Forward Links,
  a text editor) goes to the PDF where it is already open, in any editor group,
  floating windows included, and typing stays in the note. A PDF that is not
  open goes to a group that already shows a PDF, else opens in the note's group.
  A click that asks for the side (Mod+Alt-click) is obeyed; Mod-click and a
  middle click, which open other files in a new tab, use the PDF's tab.
- **Open Location.** **VSCodian PDF: Open Location…** takes a link an agent printed and
  opens that page with the box highlighted, or scrolls to and flashes the
  passage its `#page=N:~:text=…` names.

## Side panel

A PDF moved into a floating window (**View: Move Editor into New Window**) has
no side bar: VS Code gives such a window only editors, a title bar and a status
bar. The PDF Outline in the VSCodian side bar is then out of reach, because reaching it
means clicking the main window, which makes that window's note the active
editor, and the Outline shows only the active PDF's bookmarks. That is as it
should be, and it is unchanged. The fix is a panel inside the viewer, which goes
with the PDF wherever it is.

- **Turning it on.** **VSCodian PDF: Toggle Side Panel**, from the Command Palette or
  the viewer's right-click menu, or the button in the editor
  title bar (`layout-sidebar-left-off` to show it, `layout-sidebar-left` to hide
  it, as VS Code's own side bar toggles; a floating window has the title bar
  button too). It is hidden at first, and manual: nothing detects a floating
  window. It takes no default key (the free ones are VS Code's, or are taken
  by the viewer); bind `vscodian.pdf.toggleSidePanel` in Keyboard Shortcuts, with
  the `when` of the other viewer keys if you like
  (`activeCustomEditorId == 'vscodian.pdf.viewer' && !inputFocus`).
  The panel never takes the keyboard from the pages: it has it only after you
  click into it or Tab to it.
- **Remembered.** The extension keeps the panel's state, open or not, its width
  and its tab, for each PDF editor while it exists (hiding and showing the tab,
  moving it into a window, or the file changing leave it as it was), and the last
  state you chose in any editor, in the extension's global state, as the start of
  the next one. So a new PDF opens with the panel as you last left it, and each
  open PDF keeps its own.
- **Thumbnails.** Small pictures of the pages, drawn by EmbedPDF's render plugin
  as they scroll into view: only the pages in view and a few around them are
  drawn (nearest the middle first), a page scrolled away before it was drawn is
  cancelled, and the pictures kept are limited, so a thousand-page PDF costs
  no more than a short one. The page number is under each; the page being read
  is selected, and a click goes to a page. A page stored with `/Rotate` is drawn
  turned, as the viewer shows it. The paper's colour (dark paper) and
  new marks draw them again.
- **Outline.** The PDF's own outline as a tree: a click goes to the bookmark's page
  and place; the twisty, and the Left and Right keys, close and open a branch.
  Expand All and Collapse All are in its header. **Follow Cursor**, the Explorer
  view's setting (`vscodian.pdf.outline.followCursor`, on by default), keeps the
  bookmark of your reading position selected, with its parents and its own
  sub-bookmarks open and every other branch closed (the same rule as the
  Explorer's: `findActiveOutlineItem`). A click selects its row at once and
  leaves the tree as it is until you move on from where it landed (so a
  double-click's second click does not land on another row, and a heading the
  jump cannot bring to the top of the page, or one that only groups others, stays
  selected); a click on a branch with a page also opens it.
- **Annotations.** Every mark of the PDF, yours and the file's own, in reading
  order: its icon, its colour, the text it marks (read from the page, for the
  rows in view), its note, and its page. A click goes to the mark and flashes its box.
  Links, popups' anchors and form fields are not listed.
- **Controls at the foot.** A floating window has no status bar either, so the
  panel ends in a strip with the status bar's eleven controls, in its order,
  with its icons, labels and tooltips: history back and forward, find, View,
  page colours (Follow, Normal, Dark), **Page 4 / 15**, previous and next page,
  the zoom, zoom out and zoom in. The page, the zoom and the page colours are
  live, and a button that cannot act (Next on the last page, Back with
  nowhere to go) is dimmed but stays in the Tab order. Each does what its
  status bar entry does, for this editor, even while another PDF is the
  active one: the viewer only says which control was pressed
  (`panelControl`), and the extension runs that control's command on the
  panel the press came from (never a command the viewer names). Go to Page,
  the zoom picker and View open as from the status bar. In a narrow panel the
  strip wraps, keeping a label with its buttons, and cuts text that does not
  fit short (the tooltip has it whole). It is shown while the panel is open
  and `vscodian.pdf.toolbar.mode` is not `none`; it ignores
  `statusBarButtons`, and zen mode does not hide it.
- **Looks like VS Code.** It uses only VS Code's theme variables (`sideBar.*`,
  `sideBarSectionHeader.*`, `list.*`, `tree.indentGuidesStroke`, `focusBorder`,
  `sash.hoverBorder`, `panelTitle.*`, `badge.*`) and its fonts, with codicons for
  every icon. The tabs are icons (three names do not fit a narrow panel; each has
  a tooltip and an accessible name) styled as the Panel's title tabs; rows are 22
  px with twisties and indent guides; a 4 px sash on the right edge resizes the
  panel (160 px up to 60 % of the viewer; double-click, or Enter on the sash,
  puts it back to 240 px; the Left and Right keys move it from the keyboard). A
  width saved in a wide editor is drawn within that share of a narrower one
  (a split, a floating window) and comes back when the viewer is wide enough:
  only a drag changes it.
  High-contrast themes draw the borders and outlines their variables ask for.
- **Keys**, as in a VS Code list: Up and Down, Home and End, Page Up and Page Down
  move; Left and Right close and open a branch (and step out of and into it);
  Enter and Space open the row. Left and Right on the tabs move between and choose
  them. These keys are the panel's while it has the keyboard, not the pages'
  (Find, and Escape for it, work as in the pages). Roles are `tablist`, `tab` and
  `tabpanel`, and `tree` and `treeitem` with `aria-level` and `aria-expanded`
  (`listbox` and `option` for the flat lists), with the focused row as the list's
  `aria-activedescendant`.

**Limits.** The panel's state is not kept across a VS Code restart for a PDF
editor of its own (the last choice starts it). Every press in the strip goes
through the extension host, so in a remote window each waits for a round trip
to it. Search results and attachments
are not here yet. The Outline tab follows the cursor at each move, and takes
the setting at the next move after it changes.

## Toolbar and shortcuts

![The viewer with its controls in the editor title bar and the status bar](docs/images/toolbar-chrome-dark.png)

`vscodian.pdf.toolbar.mode` is `chrome` (status bar) or `none`. **VSCodian PDF: Choose
Toolbar Location…** (also in the editor's **…** menu) switches it, and every
open PDF follows at once.

| Mode               | Controls                                                                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chrome` (default) | Editor title buttons (find, zoom out and in, fit page or width, Select Text, View; Select Region when regions are enabled) and status bar entries for the page, zoom and View. Click them to open Go to Page, the zoom picker or view choices. |
| `none`             | No controls: keyboard shortcuts, the right-click menu, the **…** menu and the command palette.                                                                                                                         |

![The zoom picker, opened from the status bar](docs/images/toolbar-zoom-picker.png)

Every action is also a **VSCodian PDF:** command with a shortcut, active while a PDF
editor has focus (not in a text field, the side bar or the panel):

| Action                 | Windows / Linux           | macOS               |
| ---------------------- | ------------------------- | ------------------- |
| Previous / next page   | Alt+PageUp / Alt+PageDown | ⌥PageUp / ⌥PageDown |
| Previous / next page, keeping the zoom and the place in the page | ←/→, and Ctrl+Alt+↑/↓ | ←/→, and ⌥↑/↓ |
| Go to page…            | Ctrl+G                    | ⌃G                  |
| Zoom in / out          | Ctrl+= / Ctrl+-           | ⌘= / ⌘-             |
| Pick a zoom…           | click the status bar zoom |                     |
| Fit width              | Ctrl+0                    | ⌘0                  |
| Fit page               | Ctrl+Alt+0                | ⌥⌘0                 |
| Find in PDF            | Ctrl+F                    | ⌘F                  |
| Go to outline item…    | Ctrl+Shift+O              | ⌘⇧O                 |
| Toggle the Outline | Ctrl+Alt+O                | ⌃⌘O                 |
| Select Text tool       | Ctrl+Alt+T                | ⌃⌘T                 |
| Select Region tool (when regions enabled) | Ctrl+Alt+R                | ⌃⌘R                 |

⌥Arrow on macOS is what Preview does to turn pages keeping the zoom (confirmed by the user, not by Apple documentation). Plain Alt+←/→ stay VS Code's Go Back / Forward, which is why Windows and Linux use Ctrl+Alt+Arrow.

As in other PDF readers, Space and Shift+Space move a screen forward and back
like Page Down and Page Up (on a button Space presses it instead),
and Home and End go to the first and the last page; Back returns from those.

By default (`vscodian.pdf.view.arrowsKeepPlace`) plain ←/→ turn the page keeping the zoom and the place in it, and ⌥←/→ (Ctrl+Alt+←/→ on Windows and Linux) take the arrows' other meaning: pan a zoomed page and turn it at its edge, to the top of the next page. Turn the setting off to swap them back. ↑/↓ always pan, and ⌥↑/↓ always keep the place.

While a PDF has focus, these take over the editor-wide meanings of the same
keys (Ctrl+G is Go to Line elsewhere, Ctrl+0 focuses the side bar, Ctrl+= zooms
the window). Set `vscodian.pdf.keyboardShortcuts` to `false` to leave every key
to VS Code (the **VSCodian PDF:** commands remain, unbound, for **Keyboard Shortcuts**).
Some desktops keep Ctrl+Alt+T for opening a terminal; rebind it there if so.

The editor title bar keeps the viewer's actions in its **…** menu (the menu
lists every action, grouped), so the status bar also shows history back and
forward, previous and next page, zoom out and in, and find buttons. Set
`vscodian.pdf.toolbar.statusBarButtons` to `never` to leave only the page,
zoom and View.

![Cursor: page, zoom and find in the status bar](docs/images/toolbar-cursor.png)

A PDF in a window of its own has no status bar; its [side panel](#side-panel)
ends in a strip with the same controls.

## Settings

**VSCodian PDF: Open Settings** opens the Settings editor on this extension; **VSCodian PDF: Change Setting…** lists every setting and edits it by type; there are also toggles for smooth scrolling and keyboard shortcuts. See [docs/settings.md](docs/settings.md).

## Zen mode

**VSCodian PDF: Enter Zen Mode** (`Ctrl+Alt+Z`, `Ctrl+Cmd+Z` on macOS) is VS Code's Zen Mode for the PDF. The status bar is hidden while it lasts, so the PDF controls are the keyboard shortcuts and the command palette (and the strip at the foot of the viewer's [side panel](#side-panel), if you leave it open: zen does not hide it); the same key, **VSCodian PDF: Exit Zen Mode** or Escape Escape leaves it. See [docs/zen.md](docs/zen.md); not tried in Cursor.

## macOS Look Up

On macOS, press hard on a word (or tap it with three fingers) for the system's
Dictionary popover, as in Preview, or right-click a word and choose **Look Up**
to open it in the Dictionary app. It follows the OS the viewer runs on, so it
is also switched on in a Remote SSH or dev container window from a Mac. Turn
it off with `vscodian.pdf.lookUp.enabled`. See [docs/look-up.md](docs/look-up.md) for how the
viewer gives the system a word to find, and what needs a Mac to verify.

## What Copy Link for Agents puts on the clipboard

```text
@papers/attention.pdf#page=3

> Scaled dot-product attention
```

The text ends with a newline. With no selection:

```text
@papers/attention.pdf#page=3
```

A selection across pages has one locator line per page. A path with spaces,
`#` or parentheses is percent-encoded (`@papers/my%20paper%20%28v2%29.pdf`)
so the locator stays one token. It is not a Markdown link: pasted into a
note, it is neither clickable nor a backlink overlay.

A selection over 1,000 characters (as it would be quoted, before the `> `) is
not quoted, only located. With no quote to say which passage was meant, a text
selection's or text mark's locator names it, as a Copy Link for Notes link
does (below), one line per selected page:

```text
@papers/attention.pdf#page=3:~:text=Scaled%20dot%2Dproduct%20attention,of%20the%20values
```

A page whose passage cannot be told is the page alone.

Backlink overlays read a note's link path the way the Markdown editor opens
it, which is the PDF a click on the link opens: `./` and `../` from the note's
folder, a leading `/` from the vault's root, any other foldered path
(`papers/a.pdf`) from that root, or from the note's folder when the root has no
such file, and a bare name (`a.pdf`, what a suggested Markdown link writes for a
unique name) beside the note, else at the root, else wherever the vault finds
it. The vault is the nearest folder, from the PDF's own up to its workspace
folder, that holds one of `vscodian.markdown.vault.rootMarkers` (`.obsidian`),
else the workspace folder, and a note's links reach only PDFs in its own vault.

The overlays come from the same vault index as the Backlinks view, so a link
in an open note counts before it is saved. The index is built when it is first
needed, in the background after the PDF shows its first page; the overlays
appear when it is ready. Limits:

- A PDF in a hidden folder (such as `.raw`), in `node_modules` or hidden by
  `files.exclude` has no backlinks: the index does not list it, and notes
  there are not indexed either.
- A PDF outside every workspace folder shows the links that name it by an
  absolute path or `file:` URL in the vaults already open in the window.

**VSCodian PDF: Open Location…** takes a pasted locator or link, and clicking a
Markdown link opens that page, and shows an overlay on a passage when the link
names one. A link with a text directive (`#page=N:~:text=…`) opens at the
passage: the viewer finds it on that page
with the resolver the overlays use (no other page's text is read), scrolls so
its first line is near the top, as a box link does, and flashes its lines. A
passage that is not on the page, or a PDF whose text cannot be read, opens the
page alone, and a reader who scrolls or presses a key before the passage is
found keeps their place. A link with `selection=`, `annotation=` or `rect=`
opens at its place the same way; a link with a box alone (`&viewrect=…`) opens
at the box.
Native Cmd/Ctrl-click links in Markdown source and the agent bridge's
`open_pdf_location` read the directive too. The text Copy Link for Notes
copies opens as well when pasted into **VSCodian PDF: Open Location…**: its path from
the vault root (`/papers/a.pdf`) is tried in the workspace folders after the
same path on disk (it is the folder's when the vault is the workspace folder).

When **regions are enabled**, a region's locator may include RFC 8118
`viewrect=left,top,width,height` (PDF points from the page's top-left). MCP
`get_current_pdf_selection` can still attach a region PNG snapshot from
extension storage (`workspaceStorage/…/regions`), and **Copy / Send IDE
Context** names the same file as the region's `regionImagePath`; Copy Link
for Agents itself does not put the image path on the clipboard. See
`packages/agents/docs/agent-handoff-format.md`.

## What Copy Link for Notes puts on the clipboard

`vscodian.pdf.noteLinkFormat` chooses the format. `quote`, the default:

```text
> Scaled dot-product attention

[p. 3](/papers/attention.pdf#page=3&selection=4,0,5,20&%3A~%3Atext=Scaled%20dot%2Dproduct%20attention)
```

`callout` is PDF++'s "Quote in callout", ending on an empty line of the callout
for your comment:

```text
> [!PDF|red] [p. 3](/papers/attention.pdf#page=3&selection=4,0,5,20&color=red&…)
> > Scaled dot-product attention
> 
> 
```

`link` is the link alone. A selection of more than 100,000 characters is
linked without its quote. In the quote, lines the page wraps are joined, and
Chinese and Japanese lines join without a space. The PDF engine drops a hyphen
at a line's end, also one that belongs to the word ("self-Attention" split
there is quoted as "selfAttention"), and does not say where paragraphs end, so
a selection is usually one paragraph. A selection across pages has one link per
page on the one line, separated by `, `.

With regions on, a dragged region is PDF++'s cropped embed, in the PDF's own
coordinates: `![p. 3](/papers/attention.pdf#page=3&rect=28,160,210,272)`.
With regions off, a region is its text and the page's link. A path with spaces,
`#` or parentheses is percent-encoded, so the destination stays one token.

`selection=` is how Obsidian names the selected text. It is left out when it
cannot be told within a second.

A text selection's link (and a text mark's) also names its passage with a WICG
text directive, its colons encoded (`&%3A~%3Atext=…`; Obsidian takes a
Markdown link with a `:` for a web link), so the PDF can paint the passage as a
backlink overlay where the note links to it. The directive is short:

- A passage of up to about ten words is named whole: `text=<passage>`.
- A longer one by its two ends, `text=<start>,<end>`, about five words of each
  (eight characters of Chinese or Japanese, which are not written with
  spaces), the middle left out.
- The viewer resolves a link to the first place on the page that its start
  matches, and the first match of its end after that. A page that repeats the
  words would show the wrong passage, so each end grows a word (or character)
  at a time until the page resolves it to the selected text. A short passage
  that the page says earlier too takes the words before it (`prefix-,`), and
  so does a longer one whose ends cannot be told apart, up to about twenty
  words; beyond that, or when even the words before cannot tell it apart, the
  link is the page's alone.
- Only what must be is percent-encoded: `%`, `-`, `,`, `&`, `(`, `)`,
  `#`, `<`, `>`, `|`, `\`, backtick, `~`, spaces and control characters.
  Chinese and other non-ASCII text stay readable in the note.

The viewer works the passages out with the page text it already has when it
reports the selection (`webview/selection-passages.ts`,
`shared/note-link-passage.ts`), so a page whose text cannot be read (a PDF
that forbids copying) is linked by the page alone. Copy Link for Agents uses
the same passages, only when it does not quote the selection.

## Agent bridge (MCP, experimental, off by default)

Instead of pasting, an agent can ask the viewer for what you have selected.
Turn on `vscodian.pdf.agentBridge.enabled` (or run **VSCodian PDF: Copy MCP Setup
for Claude Code / Codex…**, which offers to) and the extension starts a local
[MCP](https://modelcontextprotocol.io/) server with these tools. In a folder
that is not trusted the server does not run, and Copy MCP Setup says so; it
starts when the folder is trusted.

| Tool                         | What it does                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_current_pdf_selection`  | The text or region selected in the PDF you last looked at: its locator and the whole quote, however long (Copy Link for Agents leaves a long quote out), and for a region its PNG snapshot.                                                                                                       |
| `get_current_note_selection` | The selection in VSCodian (the same extension), as `@path#lines` and the whole quoted text, however long (Copy Link for Agents leaves a long quote out; see `packages/agents/docs/agent-handoff-format.md`).                                                                                      |
| `get_ide_context`            | Where you are in VSCodian's notes and PDFs, as JSON (below). Also the resource `vscodian://ide-context`, for agents that can @-mention MCP resources.                                                                                                                                              |
| `open_pdf_location`          | Opens a `path#page=N&viewrect=…` or `path#page=N:~:text=…` link in the viewer, at the box or the passage, and says which page it opened. A PDF that is already open is shown where it is (no new tab); otherwise it opens beside the editor you are in. The keyboard focus, the active group and the editor in front do not change. The PDF must be in the workspace.                                                                                                                                        |
| `get_pdf_info`               | A PDF's page count, the page and zoom you are at, its bookmarks (title, page and depth; the first 200), its SHA-256, and whether it is in `vscodian.pdf.annotations.protectedFolders`. `path` is optional: the last PDF you viewed. Page count, position, bookmarks and hash are those of the **open** viewer; a PDF that is not open reports only that. Document metadata is not read yet. |
| `find_notes_citing_pdf`      | The Markdown notes that link to a PDF (`[p. 3](papers/paper.pdf#page=3)`), each with the page, the quoted passage and the region the link names (the first 100). `path` is optional: the last PDF you viewed. Unsaved edits of open notes count. The first call in a vault waits while its notes are indexed. |
| `get_pdf_page_text`          | The text of pages of a PDF (`firstPage`, optional `lastPage`; 1-based), as PDFium extracts it, line breaks as `\n`. At most 20 pages and about 50,000 characters a call: `truncated` and `nextPage` say where to carry on. |
| `find_in_pdf`                | Where a text occurs in a PDF: case and whitespace (line breaks included) do not matter. The total `count`, and the first `maxResults` (default 20, at most 50) as page, a one-line snippet of about 160 characters and a link that opens the page at the match. Plain text, no patterns. |
| `locate_pdf_quote`           | Which page holds a quoted passage (`quote`, optional `prefix`, `suffix` and `page`), matched like a browser's text fragment, with a link to it. One match per page (the first place on it), at most 10 pages; `ambiguous` is true when more than one page matches, and nothing found is `found: false`, not an error. |
| `list_pdf_annotations`       | VSCodian's own marks on a PDF, read from their file (`.vscodian/pdf-annotations/<sha256>.json`; not the annotations inside the PDF): page, kind, colour, the text a text mark covers (read from the PDF, up to 120 characters), the start of its note, when it was made and a link, in reading order. The first 500; none when there is no file. |

The four text tools read the PDF **from its file** with the extension host's
own PDFium (the second one, `dist/pdf/outline-engine.js`, started on the first
call), so the PDF need not be open in a viewer. The text of the last four PDFs
read is kept while their modification time and size stay the same, and one PDF
is read at a time. A PDF that needs a password, forbids copying its text in its
permissions, is larger than 200 MB, or is not inside the workspace is refused
with that reason (for `list_pdf_annotations` the marks are still listed, without
their text, and `textNote` says why). A scanned PDF has no text layer, so its
pages come back empty. Links are `path#page=N:~:text=…` (or
`&viewrect=…` for a mark that covers no text), the path as the other tools write
it; a link finds the first occurrence of its text on the page, so several matches
on one page share a link.

Every tool but `open_pdf_location` is read-only (`readOnlyHint`). A tool that
takes a file (`path`, `link`) accepts a PDF **inside the window's workspace
folders** and nothing else: a path outside them, a `..` or a symbolic link
that leads out, and a file that is missing all get the same refusal, which
does not say whether the file exists. Left out, `path` is the PDF you last
viewed, wherever it is. A path in two folders of a multi-root workspace is
refused as ambiguous (give an absolute path). A leading `/` that names no PDF
of the workspace on disk is read from the workspace folders, as **Copy Link for
Notes** writes it.

`get_ide_context` reads the IDE context packet that **Copy IDE Context** builds
(`packages/agents/src/ide-context`: scrubbed and truncated to its caps, 8,000
characters of selected text) and answers with:

- `note`: the active note (else the first open one): `path`, `dirty`, the
  selected lines and text, the headings above the selection (`headingPath`);
- `pdf`: the PDF you viewed last: `path`, `page`, `pageCount`, `zoomPercent`,
  `sha256`, the selected passage with its pages or the selected region as a
  `viewrect`, and a `locator` (`path#page=3:~:text=…`, or
  `path#page=2&viewrect=…`);
- `tabs`: VSCodian's open tabs (notes and PDFs of the workspace) with `visible`
  (shown by its editor group), `active` (the one you are in) and `dirty`;
  `focus` says whether that is a note or a PDF.

What VSCodian's API does not report is left out: a note's caret (a selection
comes as its lines and text; a caret with line and column comes only from a
text editor showing the same note), and the lines a note shows.

The server is off by default because it opens a port. When on, it listens on
`127.0.0.1` only, on a random port, requires a random bearer token in the
`Authorization` header (never in the URL), and refuses requests that carry a
browser `Origin`. Turning the setting off stops it at once; no reload is
needed.

- **VS Code** (chat agent mode) registers the server through
  `vscode.lm.registerMcpServerDefinitionProvider`, with the token in a header.
- **Cursor** registers it through its documented
  [`vscode.cursor.mcp.registerServer`](https://cursor.com/docs/context/mcp-extension-api)
  as a stdio server: Cursor starts the shim below with its own Electron as
  the Node runtime (`ELECTRON_RUN_AS_NODE`), told this window's process id,
  so each window's agent talks to its own window. No token is registered; the
  shim reads it from the bridge's discovery file. (Cursor stubs VS Code's
  provider API, and its remote registration drops request headers as of
  3.30.14, so a URL registration cannot carry the token.) Check it in
  **Cursor Settings → Tools & MCPs**: the server is listed as
  `extension-agent-pdf-viewer`, connected, with its tools.
- **Claude Code** and **Codex** connect through the same small stdio shim:
  **VSCodian PDF: Copy MCP Setup for Claude Code / Codex…** copies the `claude mcp add …`
  or `codex mcp add …` command (or a config snippet) to run once; on Windows
  each command comes in a PowerShell and a cmd form, and the cmd form is left
  out when the shim's path contains `%`, which cmd would expand. The shim picks
  the window whose workspace contains the agent's folder (the most specific
  one when workspaces nest), from the files each running bridge writes to
  `~/.agent-pdf-viewer/bridges/` (a bridge starting removes those of
  windows that crashed). If no window matches, or two match
  equally, it refuses rather than guess; set `AGENT_PDF_BRIDGE_PID` (shown
  in the extension's log) to name the window.

This is a prototype: the tools, the stdio shim and the header-only token have
a real-VS Code test (`test/vscode/agent-bridge-mcp.spec.ts`), but the Cursor
registration is checked by unit tests against the API's shape, not by an
automated test against a running Cursor (it was checked by hand in Cursor
3.30.14: **Cursor Settings → Tools & MCPs** listed the server as connected). The server now exposes 10 tools and 1 resource.

## Opening a location from another extension

```ts
await vscode.commands.executeCommand(
  "vscodian.pdf.openLocation",
  vscode.Uri.file("/path/to/paper.pdf"),
  { page: 3, viewRect: { left: 72, top: 83, width: 134, height: 21 } },
);
```

The command also accepts a link string such as
`papers/paper.pdf#page=3&viewrect=72,83,134,21`.

## With LLM Wiki installed

LLM Wiki for VS Code ships its own PDF viewer for now. Both register as the
default editor for `*.pdf`, so VS Code asks which one to use; pick one with
**Reopen Editor With…** or the `workbench.editorAssociations` setting.

## How it is built

```text
src/
├── shared/      used on both sides; no DOM, no VS Code, no Node
│   ├── messages.ts       every message between extension and viewer, validated
│   ├── selection.ts      text and region selections
│   ├── pdf-location.ts   page + viewrect links (RFC 8118)
│   ├── item-map.ts       which of the engine's characters each PDF.js text item holds
│   ├── selection-map.ts  Obsidian's `selection=` numbers, to and from characters
│   ├── place-boxes.ts    the boxes `rect=`, `annotation=` and `viewrect=` name
│   ├── agent-text.ts     the text Copy Link for Agents hands over
│   ├── note-link-text.ts the Markdown Copy Link for Notes copies
│   ├── note-text-messages.ts  the extension asks the viewer for that text
│   ├── note-link-format.ts    the formats of `noteLinkFormat`
│   ├── link-colors.ts    the palette a link's `color` names
│   ├── agent-target.ts   the agent targets the copyLinkForAgent.target setting names
│   ├── note-reference.ts the @note#lines text the agent bridge returns
│   │                     (shared format: packages/agents/docs/agent-handoff-format.md)
│   ├── region-text.ts    the text inside a region, line by line
│   ├── region-reader.ts  reading a region's text from a page; a mark's boxes. The
│   │                     viewer and the host's PDFium both use it
│   ├── text-boxes.ts     the box of each character of a page's text layout
│   ├── outline-sections.ts  a PDF's bookmarks as a flat list of pages and titles
│   ├── zoom-steps.ts     the zoom levels the buttons and keys step through
│   ├── side-panel.ts, side-panel-messages.ts  the panel's state, and its messages
│   ├── panel-controls.ts  the eleven controls the status bar and the side panel's
│   │                     strip share: order, icons, text, tooltips, commands
│   ├── list-window.ts, thumbnails.ts, tree-keys.ts, outline-tree.ts,
│   │                     annotation-rows.ts  what the panel's lists show and do
│   ├── view-state.ts     page and zoom reported by the viewer; view actions
│   ├── toolbar-settings.ts  the toolbar modes
│   ├── picture-swap.ts   a page keeps its picture until the next is decoded
│   ├── annotation-merge.ts  two panes' saves of one annotation file, merged by mark
│   └── geometry.ts       page rectangles
├── host/viewer/ the panel's half of the viewer; note-text.ts asks for a note's
│                text and waits for the answer
├── bridge-stdio/  the stdio shim Claude Code and Codex run to reach the bridge
├── extension/   the VS Code side
│   ├── extension.ts            activation: builds the plugin runtime, nothing else
│   ├── outlines/               the bookmarks of PDFs, for `[[paper.pdf#` in VSCodian:
│   │                           a cached reader, inside-folders.ts, which reads no
│   │                           PDF whose real path leaves the workspace, and
│   │                           engine.ts, a separate lazily loaded bundle
│   │                           (outline-engine.js) of PDFium that loads the
│   │                           viewer's embedpdf.wasm
│   ├── pdf-text/               a PDF's text for the agent bridge's tools: the
│   │                           reader (cached, one PDF at a time, refuses a locked,
│   │                           copy-protected, large or outside PDF with its
│   │                           reason) and its engine, which is exported from the
│   │                           same outline-engine.js bundle
│   ├── runtime/                plugin manifests and the runtime: dependency order,
│   │                           transactional start (a failed plugin rolls back what
│   │                           it registered), teardown in reverse order
│   └── plugins/                one folder per plugin, each with a manifest
│       ├── catalog.ts, services.ts   which plugins exist; the services they share
│       ├── pdf/                the custom editor: panels, loading, reloads,
│       │                       selections, navigation, view commands, page HTML
│       ├── pdfToolbar/         where the controls go; status bar entries
│       ├── pdfOutline/         the PDF rows of the Outline view
│       ├── pdfRegions/         region snapshots saved for agents (size-capped)
│       └── agentBridge/        AgentHandoff (Copy Link for Agents), the agent
│                               chat, and the opt-in MCP bridge (mcp/), whose
│                               server is a separate lazily loaded bundle
└── webview/     the viewer (React + EmbedPDF), one module per concern
    ├── main.tsx, host.ts       entry and messages to the extension
    ├── outbox.ts               state reports batched into versioned patches
    ├── engine-host.ts          the page's one engine, kept across reloads
    ├── engine-failure.ts       when the worker gives way to the main thread
    ├── engine-health.ts        an engine that dies after the PDF opened
    ├── password-prompt.tsx     a locked PDF's password
    ├── pdfjs.ts                PDF.js, loaded only when a link's place needs it
    │                           (Obsidian numbers its text items)
    ├── place-source.ts, place-rects.ts  where a link's place is on its page, for
    │                           the overlays and the arrival; text-items.ts, the
    │                           `selection=` numbers of a range of characters
    ├── engine.tsx, plugins.ts  PDFium in a worker (main-thread fallback);
    │                           the plugins EmbedPDF 3 runs (stage, render, …)
    ├── viewer.tsx              search, the side panel, the Stage and its pages
    ├── view-sync.ts            page and zoom to the extension, its actions back
    ├── tool-mode.ts            the Select Text and Select Region tools
    ├── page.tsx, page-links.tsx  one page's layers in the Stage
    ├── page-picture-hold.ts    a zoom step keeps the page's picture on screen
    │                           until the new one is decoded
    ├── navigation.ts           pages, locations, highlights (Stage verbs)
    ├── stage-layout.ts, stage-position.ts  layout choices and the reading
    │                           place, to and from the Stage
    ├── reading-position.ts     the place and zoom kept across reloads
    ├── smooth-scrolling.ts     animated wheel notches in continuous reading
    ├── paged-wheel.ts          a wheel as a pan in paged reading
    ├── axis-locked-wheel.ts    a nearly straight swipe pans along one axis
    ├── text-access.ts          the page text and its glyph boxes, as a plugin
    ├── annotation-store-session.ts  marks to and from their file
    ├── annotation-store-sync.ts     another pane's saved marks, shown here
    ├── selection.ts            reporting text and region selections
    ├── note-text.ts, use-note-text.ts  composes the text for a note
    ├── region-details.ts       a region's text and PNG snapshot
    ├── side-panel/             the side panel: tabs, trees, thumbnails, sash
    ├── drag-release.ts         ending drags released outside the viewer
    ├── selection-edge-scroll.ts  a selection drag held at an edge scrolls
    │                           or turns the page
    ├── secondary-buttons.ts    right-clicks left to the context menu
    └── styles/                 CSS using VS Code theme colours
```

Add Quote to Note's writing is in the repository's `src/`, for it reaches both
products: `note-inserter.ts` remembers the note used last (the PDF plugin gets
it as its optional `noteInserter` service), and `note-write.ts`, with
`note-insertion.ts` for where the text goes, is built as `dist/note-write.js`
and loaded on first use; `vscodian-insert.ts` writes into VSCodian's editor.

The viewer renders untrusted PDF content, so the extension accepts only
well-formed messages from it (`shared/messages.ts`), opens only web and mail
links, and loads scripts only from the extension. The viewer never makes
network requests.

## Development

### Local PDF jump history

`VSCodian PDF: Back to Previous Location` and `VSCodian PDF: Forward to Next Location` return
through deliberate jumps in the current PDF editor. They also appear in the
editor title. These are separate from Previous/
Next Page and VS Code's file-level Back/Forward. No native or Vim shortcut changes.

Each open PDF pane keeps up to 100 locations in extension-host memory: page,
point offsets, zoom, page layout and scrolling mode/direction. Open Location,
internal links, outline entries, page-number entry and explicit Next/Previous
search-match actions record jumps. Live search previews, ordinary scrolling,
page stepping and zoom changes do not add stops. Back/Forward refresh the place
being left, suppress replay recording, and commit only after the viewer
acknowledges restoration. A new jump drops the forward branch.
Pressing Enter or a match-step button commits the first search preview with its
pre-search origin, even when the sole match is already visible.

Two panes of the same PDF have separate stacks. A stack survives webview
recreation and file refresh while its pane remains open; closing the pane or
restarting the extension host clears it. History is not written to disk or
shared with Markdown. New input supersedes delayed startup/history restoration.

Open Location checks that its target is a PDF file, asks when a relative path
matches multiple workspace roots, and reports invalid page destinations instead
of silently opening somewhere else.

```sh
pnpm install
pnpm build            # dist/extension.js and dist/webview/
pnpm check            # lint, typecheck, unit tests
pnpm test:browser     # the viewer in Chromium, with a stand-in for VS Code
pnpm test:vscode      # the packaged extension in a real VS Code window (CI runs it too)
pnpm check:full       # check, test:browser, test:quality and test:vscode, in that order
pnpm package          # production build and .vsix
```

`test:vscode` downloads VS Code into `.vscode-test/`, installs the extension
into a throwaway profile and home folder under `/tmp`, and drives the window
with Playwright. It never touches your own VS Code settings or extensions. Set
`VSCODE_EXECUTABLE` to test another build, or Cursor (its `cursor` executable,
for example `…/usr/share/cursor/cursor` in an extracted AppImage). On Linux
it opens the window on a private 1920×1080 Xvfb display of its own;
`VSCODIAN_VSCODE_DISPLAY=inherit` keeps your display instead.

Set `VSCODE_TEST_USE_SOURCE=1` to load the built extension and test fixtures
through VS Code's extension development paths without installing any VSIX.
For example, `VSCODE_TEST_USE_SOURCE=1 pnpm check:full` runs all
local checks in this mode; `pnpm package` separately verifies packaging.

On macOS, an empty test home can prompt for Keychain access. For credential-free
synthetic runs, `VSCODE_TEST_MOCK_KEYCHAIN=1` opts into Chromium's mock Keychain.
It is off by default; never use it with real accounts or personal profiles.
The native harness requests custom rendered menus for its DOM driver. Some forks
(including Cursor 3.23 on macOS) still use native menus; verify those paths with
native computer-use rather than replacing menu assertions with palette commands.

`pnpm test:vscode:restricted` runs just the Restricted Mode spec
(`test/vscode/restricted`); `pnpm test:vscode` and CI's `vscode (pdf-restricted)`
job run it too. It starts a fresh isolated profile with workspace trust
enabled and proves that the viewer renders while workspace settings cannot
override the user's disabled bridge and clipboard-only agent target. The other
PDF specs disable workspace trust, so they cannot establish this. (The
Cmd-click spec does not run there: VS Code asks the reader to trust the
folder before it runs a `command:` link, and VSCodian's links to a PDF in a
note are such links.) Run the native suites sequentially; they use the same
throwaway test directory.

Which of these run before a push and before a merge is in
[AGENTS.md](../../AGENTS.md). `pnpm check:full` stops at the first failure and
does not include CI's packaging, size, secret-scan or audit jobs.

On a shared machine, run one heavy suite at a time and use a private X display
for the VS Code tests. The browser harness uses port 8990 and can reuse an
existing server locally: set `PORT` to isolate concurrent worktrees, check that
the port is free before starting, or verify
that its server belongs to this checkout and serves the current build. Do not
stop another session's server or editor to free it.

Test PDFs are generated by `test/fixtures/make-fixtures.mjs`, so every
coordinate in the tests is known.

## CI and quality gates

[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs on every pull
request and on pushes to `main`. Each job, and how to run it locally:

| Job                       | What it proves                                                                                                                                                                                         | Locally                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `check` | Prettier, lint, typecheck, unit tests and generated contributions pass | `pnpm check` |
| `check (windows)` | The unit tests pass on Windows | `pnpm test` |
| `browser` | The webview suite in Chromium; on failure, `test-results/` is uploaded | `pnpm test:browser` |
| `quality` | Scroll smoothness and opening speed stay within their budgets | `pnpm test:quality` |
| `package` | `pnpm package` builds the VSIX, leaves committed files unchanged, and the VSIX is under 20 MB with no tests, sources, source maps or unreviewed secret-shaped strings, and the PDF engine once; the webview entry and the extension host grow no more than 10% over `scripts/bundle-baseline.json`; the VSIX is uploaded as the `vsix` artifact | `pnpm package && bash .github/scripts/check-vsix.sh *.vsix 20 && node scripts/bundle-size.mjs` |
| `secret-scan`             | gitleaks finds no secrets in the git history                                                                                                                                                           | `gitleaks git --redact .`                                     |
| `audit (advisory)`        | `pnpm audit --prod`; a warning, never a failure                                                                                                                                                        | `pnpm audit --prod`                                           |

CI's `vscode` jobs run the real-VS Code specs (`pnpm test:vscode`) in a pinned
VS Code release. Cursor cannot run in CI, so test it by hand with
`VSCODE_EXECUTABLE=<cursor executable> pnpm test:vscode`. CI never
uses API keys or other secrets. Dependabot proposes grouped npm and
GitHub Actions updates weekly.

Pushing a tag `v<version>` that matches `package.json` runs
[`release.yml`](../../.github/workflows/release.yml). It checks that the tag's
commit is on `main`, runs `pnpm test:browser`, `pnpm test:quality` and the
real-VS Code suites on it, then `pnpm check`, Marketplace Trusted Publishing, and a GitHub Release
with the VSIX attached. The version's `CHANGELOG.md` heading picks the
channel: `(pre-release, …)` packages with `pnpm package:pre-release` and
publishes a pre-release (a GitHub pre-release too), any other heading
`pnpm package:release` and a release. The job checks the VSIX's own
pre-release mark, which is what the Marketplace reads, before it publishes. Open VSX publishing stays manual:
`pnpm dlx ovsx publish <file>.vsix -p <token>`. Do not store that token in
the repository.

## License

MIT. Third-party licenses (EmbedPDF, PDFium, React, PDF.js and its CMaps) are in
[THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

### Precise links from the built-in Markdown editor

Cmd-click (Ctrl-click on Windows/Linux) on an inline local link such as
`[Excerpt](docs/paper.pdf#page=9&viewrect=72,130,100,30)` opens the PDF in the source
editor group and delivers the page/region to that exact pane, including a reused
pane. Native Back returns to the Markdown source location. Each PDF pane retains
its separate precise-jump history.

The document-link provider handles only valid PDF location fragments in local
workspace Markdown files. It verifies signed source/version tickets and real-path
workspace containment, including in Restricted Mode. External links, ordinary
files and unsupported Markdown link syntax stay with VS Code. A newer click,
unrelated editor departure or source edit cancels pending delivery. The public
command-link callback has no side-open modifier context, so this route uses the
source group. A manual switch to the exact expected target is indistinguishable
from VS Code's concurrent built-in definition gesture.
