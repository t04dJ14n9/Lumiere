# Tables

Edit Markdown tables as a grid with cell editing, rectangular selections,
row/column operations and clipboard commands, like Obsidian's Live Preview tables.
As in Obsidian, a column added with Insert Column or the menu is aligned as the
column beside it; the add strip's new last column has no alignment. Align Default, beside the three alignments, writes a delimiter without colons,
and **Table: Delete Table** removes the table, as in Obsidian. Sort by
column, in the cell menu and the column grip's menu as in Obsidian, compares
the text each cell shows (its rendering, so `[[Note|Zed]]` sorts as "Zed"),
with Obsidian's numeric, case-insensitive collator; the palette's **Table:
Sort Ascending** and **Sort Descending** are VSCodian's own entry points.

## How it works

A table widget wires a rendered grid to a cell projection, selection, keyboard,
clipboard and toolbar collaborator. The projection reserializes the entire table
with column-aligned padding on each cell edit, in the existing native input group;
it never owns undo history. Only the rows whose text changed are edited in the
note, and each table source is parsed once however many readers ask for it
(`parsedTable` keeps the last few). Cells past the header's width, which GFM does not
render, stay in the source: every rewrite writes them back after their row,
which keeps them through row moves and column edits. The controller reconciles
incoming snapshots, preserving the active cell editor across structural edits.
When a row or column is added, removed or moved, a cell whose text a rendered
cell already shows takes that rendering instead of going through the render
pipeline again; its render pass is given the cell's new line, which a task
box in the cell writes to. A cell with a footnote reference is always rendered
again (its number depends on its place), and `render/changed` keeps no old
rendering.

The table never cancels wheel input: whether it is hovered, a cell is open
or cells are selected, the browser scrolls the note natively. `.table-scroll`
hides vertical overflow, so it cannot take a vertical wheel, and an open
cell's scroller is no scroll container at all: the cell grows with its text,
so its caret is never clipped and its text never scrolls sideways.
Horizontal and Shift-wheel gestures stay with the table's overflow box.
Chromium latches a mostly vertical diagonal wheel to `.table-scroll` when the
table can take its sideways part, dropping the vertical part; once the table
has panned for it, a passive listener scrolls the note by that vertical part.
A gesture that is nearly straight is locked to its axis before that matters
(`scrollAxisLock`, following `editor.scrollPredominantAxis`): from its first
events on, an up and down one over a wide table scrolls the note and never
the table, and a sideways one scrolls the table and never the note. That is
the one case where a wheel over a table is cancelled, and only for a locked
gesture that carries stray movement across its axis; the diagonal listener
ignores a wheel that has been cancelled, and keeps handling the gestures the
lock leaves free.
The widget ignores events, so CodeMirror never hears a wheel over it; another
passive listener reports vertical table wheel input through the editor's
public scroll-input event, which cancels saved-view scroll restoration.

A table is at most as wide as the note, and its cells wrap: the browser's
table layout gives short columns their full width and shares the rest among
long ones. A column the browser sizes narrows only to a readable measure (its
text's full width when short, else about 12 characters, `calc-size()` in
`tables.css`); past that the table grows wider than the note and scrolls
sideways. An open cell wraps the same way, so opening it keeps the column.

Drag a column's right border, in any row, to set its width; dragged widths
may go below the readable measure. Within 2 px
of the border the cursor turns to `col-resize` and an accent guide runs down
the table; 3 px in, a press is the cell's again (it opens at the end of the
text, or in the next cell at the start). While dragging, every other column
keeps its width. Widths stay with the open table (across edits, added rows
and columns, and scrolling away and back) and are never written to the note:
Obsidian has no column resizing for Markdown tables and keeps no widths, and
GFM has no syntax for them.
Every rewrite of the table (a paste, Delete, an added row or column, a moved
column) goes through `TableGrid.replace`, which, for a table in a list item,
indents every line after the header like the table's rows, so the table
stays in the item. It first checks that the note still holds the table's
Markdown where the widget is, and writes nothing otherwise: a table that
stays active after scrolling out of view has no position in the note, so a
`Table: …` command then does nothing rather than replace other text.

Tall wide tables also show a sticky mirror of the table's horizontal
scrollbar (BH-016) while the native bar is below the note viewport, so
columns stay reachable without scrolling to the foot; the mirror hides once
the native bar is on screen. CSS `position: sticky; bottom: 0` keeps it on
the note's bottom edge; a ResizeObserver (does the table overflow?) and an
IntersectionObserver (is the native bar on screen?) only decide whether it
shows, so scrolling the note runs no table script.

A table that starts or ends the note is drawn with no line beyond it. A press
above or below it adds one there, as Obsidian does, and text typed or pasted at
that edge of the note starts a block of its own, a blank line apart from the
table, so it never becomes a row or lands on the other side of the table. In a
note that is only a table the first key typed adds the line to type on.

The selection and focus stay in place during scrolling. An open cell keeps
the note's caret in its source, so CodeMirror keeps its table mounted however
far the note scrolls. A table unmounted while active (with a grid selection,
say) keeps its selection or cell for when it returns; the cell takes focus
back only if the unmount left focus on the body, not if the reader has since
moved to the find bar or elsewhere. Focus landing in the note's content
leaves the table, mounted or not.

Copy and Cut of selected cells put a Markdown table on the clipboard (the
block's first row as its header), as Obsidian does: as plain text and
`text/markdown`, as HTML behind `<!-- vscodian -->`, and as `obsidian/table`
JSON of the cells and alignments. Keys, the cell menu and VS Code's Edit menu
all run the browser's own command, whose `copy` or `cut` event the table fills;
the host's clipboard, which takes text only, is used when the browser refuses.
With cells selected the grid has the focus but not the DOM selection, so those
events (and `paste`) are routed to the active table from the document. One
selected cell is no table: it copies as its text. In an open cell, copied text
reads as it shows (`\|` as `|`, `<br>` as a line break), and with only a caret
it is the caret's line, marked `vscodian/line` on the clipboard: pasted at a
caret, in a cell or in the note, it goes in as a line of its own above the
caret's (the menu's Paste reads only text, and puts it at the caret). A menu Cut through the host clears its cells only after
the clipboard has the text: a write that fails leaves them as they were.
With Vim enabled, collapsed normal-mode outer source landings open the owning
cell at its mapped offset after the outer update. Entry rejects stale work,
pointer selections, document edits, pending/visual/insert modes and projection
transactions. The delimiter line maps to the last row's first cell, as measured.
Padding and internal trailing pipes belong to the preceding cell; the leading
and final pipes fall back to the first cell at offset zero.
Render passes are cancelled before a cell editor takes over their DOM. All
plugin registrations and widget lifetimes end when the plugin stops.
Insert Table goes on into the new table's first header cell, as Obsidian does,
when the note has the focus and shows Live Preview.
From the text around a table, Left, Right, Backspace and Delete at its edge
(with their word forms and macOS's Ctrl-B, F, H, D and K) open the near corner
cell, so the caret never walks the
hidden source and no line is joined onto a row. With several carets such a key
does nothing.
Delete, Backspace and Cut over a grid selection of whole rows or columns remove
them, and over every cell the table, as in Obsidian; rows taken from the top or
the bottom leave an empty line there with the caret on it. A block of cells is
only emptied, and the caret goes to its first cell (Delete: its last). The
menu's Clear selected cells empties them and keeps them selected, and its Delete
selected cells removes them as Backspace does.
Shift+Tab in the first header cell adds an empty header row above, and Tab in
the last cell a row below. Over selected cells, Tab and Shift+Tab move from the
cell the selection started at, or after a paste over them from the last cell
written; the cells stay selected, on the same rows and columns, and an outline
marks the cell Tab has reached. One selected cell is no block: Tab opens the
next, and a paste goes in at its caret.
A click on the empty space beside a table puts the caret on the line after it, as
in Obsidian (at the note's end it adds a blank line, unless the note is
read-only).
Shift-clicking another cell while one is open selects the cells between them, as
in Obsidian.
In Live Preview, typing and deleting keep the blank line above a table, without
which Obsidian shows it as text: typing on that line adds a line break after the
text, Backspace there only moves the caret up, and Delete at the end of the
paragraph above leaves it. Undo, outside changes, composition and Vim's normal
and visual modes are left alone.
Mod-Home, Mod-End, Page Up, Page Down and their macOS arrow forms leave an open
cell and move through the note from that side of the table, as in Obsidian.
With cells selected in the grid, Bold, Italic, Strikethrough, Highlight, Code
and Clear formatting act on each cell, and the formatting plugin's other
commands refuse.
A read-only note (sync failed for good) edits no table: no cell opens (the
arrows move the caret past the table, and a cell left open closes when
another is asked for). Where a key would open a cell (Tab, the arrows,
leaving a grid selection) the cell is selected in the grid instead, with
the focus on the grid, so the keys keep moving through the table, and a
right-click outside the grid selection selects the clicked cell the same
way (focus on the grid), so its menu acts on it. A press starts no selection, the table commands and every whole-table write
refuse (a sort also after rendering its keys), leaving the table at the
note's edge adds no blank line, and an open cell becomes
read-only with the note, so typing and formatting commands in it refuse too.
A change dispatched to the cell anyway (Shift+Enter's `<br>`, the menu's
Cut, Paste and Clear formatting) is dropped, and those menu items leave the
cell, its selection and the grid selection as they were.

## Files

- `manifest.ts`: settings identity and table command contributions.
- `webview.ts`: named registrations for rendering, wheel input, projection and commands.
- `environment.ts`: injected capabilities available to table interactions.
- `content.ts`: asynchronous render-pass ownership, cancellation, moving a kept rendering to its cell's new line, and rendering a cell's text apart for a sort key.
- `renderer-match.ts`: which `Table` nodes the editor takes: those it can parse, so not one inside a block quote.
- `widget.ts`: Live Preview widget creation, reuse and disposal; `estimatedHeight` reserves row height before measure and across off-viewport rebuilds.
- `estimated-height.ts`: pure row-count reserve used by the widget.
- `estimated-height.test.ts`: empty/invalid, row scaling, and tall-table unit cases.
- `controller.ts`: collaborator wiring and incoming snapshot reconciliation.
- `table-events.ts`: the pointer and key listeners of one table.
- `grid.ts`: source snapshot, rendered cells (and the text they show, for sorting) and whole-table edits.
- `sort-keys.ts`: each row's sort key as the cell's rendered text, whichever cell is being edited; a table edited while keys render is not sorted.
- `sort-keys.test.ts`: the same order from the edited cell as from the header, one edit for one undo, and a stale table left alone.
- `projection.ts`: active cell lifetime and edits into outer source offsets.
- `source-edits.ts`: aligned source edits that preserve unchanged cell anchors.
- `cell-editor.ts`: temporary raw Markdown cell view, input groups and Vim transfer.
- `note-edges.ts`: the lines around a table that starts or ends the note.
- `note-edges.test.ts`: the press, typing below and above, and the read-only note.
- `cell-read-only.ts`: open cells follow the note's read-only state (their copy of it comes from the editor's `noteReadOnly`).
- `read-only.test.ts`: nothing in a table edits a read-only note.
- `read-only-cells.test.ts`: an open cell drops edits, the menu, + strips and handles write nothing, and the keys keep moving through a read-only note's table.
- `cell-source.ts`: session whitespace, alignment padding and source-range tracking.
- `selection.ts`: grid selection, active-cell chrome and projected source selection.
- `selection.test.ts`: Shift-press from the open cell.
- `table-events.test.ts`: a press beside the table.
- `selection-chrome.test.ts`: selected-cell matrix and inset selection-box CSS unit tests.
- `selection-drag.ts`: pointer selection, capture and scrolling lifetime.
- `diagonal-wheel.ts`: the note's share of a mostly vertical diagonal wheel latched to the table.
- `diagonal-wheel.test.ts`: diagonal detection, room to pan, and adding the vertical part only after a pan.
- `focus-lifetime.ts`: focus retention when a table unmounts off-viewport, and clearing when focus moves into the note, mounted or not.
- `focus-lifetime.test.ts`: unmount does not count as leaving, focus in the note does even off screen; retained cell focus waits until the root is connected and nothing else has focus.
- `tables-native-scroll.spec.ts` (browser): native wheel while hovering, editing or selecting, and the open cell surviving a viewport exit.
- `scroll-input.ts`: passive report of vertical wheel over a table, which CodeMirror's own observers never see.
- `sticky-hscroll.ts`: sticky custom horizontal scrollbar for tall wide tables (BH-016), shown by observers and positioned by CSS.
- `sticky-hscroll.test.ts`: visibility and thumb-metric unit cases.
- `tables-sticky-hscroll.spec.ts` (browser): sticky bar at header, pan sync, hide at foot.
- `keyboard.ts`: grid shortcuts and movement between cells or out of the table.
- `note-motion-keys.ts`: the keys that leave a cell to move through the note.
- `navigation.ts`: text boundaries, document entry and Vim arrows, counts and g-prefix interpretation.
- `word-motion.ts`: Unicode word endpoints and counted navigation in table row order.
- `word-navigation.ts`: per-editor resolved normal-word and document-line routing through Vim mappings and recording.
- `word-motion.test.ts`, `word-navigation.test.ts`: Unicode, direction-preserving edges, counts, mode guards, mappings and macro replay.
- `vim-entry.ts`: deferred normal-mode source entry with transaction and mode guards.
- `cell-paste.ts`: a paste into the open cell that fills cells, or over selected cells.
- `cell-copy.ts`: Copy and Cut of an open cell's text, and the note's paste of a copied cell line.
- `cell-copy.test.ts`: the open cell's Cut of the caret's line, its flavours, and its paste as a line.
- `clipboard.ts`: copy and cut of cells, the menu's clipboard items and formatting, including stale-paste checks.
- `toolbar.ts`: add-row/column controls and contextual menu lifetime. Horizontal pans on the add-row strip scroll `.table-scroll` and do not insert (BH-019); a true click still adds a row.
- `menu.ts`: menu items and their operation/focus targets; a failed action shows its message on the table.
- `handles.ts`: row/column grips, drag feedback and drop handling.
- `column-widths.ts`: the open table's column widths and their remap on column ops; the border hit test (`columnEdgeAt`); a list item's row indent (`rowPrefix`, `indentRows`).
- `column-widths.test.ts`: apply, remap, border hit and row indent unit tests.
- `column-resize.ts`: hover and drag a column's right border in any row (`col-resize` cursor, guide line); clear of the move grips.
- `hit-test.ts`: cell and axis hit testing; rows are found by binary search, so a drag reads a few row layouts per move.
- `blank-line-above.ts`: typing and deleting keep a blank line above a table.
- `blank-line-above.test.ts`: the same, and the edits left alone.
- `commands.ts`: command IDs to table operations on every selected row or column, as the context menu acts.
- `caret-cell.ts` / `caret-cell.test.ts`: opens the caret's cell when the note has the keyboard and the table is drawn: on the first letter typed, after a match of the find bar no longer shows the table as source, and when the table is drawn anew beside a Git change.
- `state.ts`: active-table registry, projection annotation and selection/action facets.
- `interactions.test.ts`: source projection, navigation, selection and menu unit tests.
- `table.test.ts`: cell-source and operation unit tests.
- `model.test.ts`: exact aligned source and pipe escaping unit tests.
- `surplus-cells.test.ts`: cells past the header's width survive cell edits, pastes and row/column operations.
- `operations.test.ts`: row/column and sort unit tests (sorting by shown text).
- `navigation.test.ts`: keyboard routing, append, exit and re-entry unit tests.
- `vim-source.test.ts`: source-column ownership, delimiter entry, transaction/mode guards and deferred-entry cancellation unit tests.
- `src/markdown/tables/model.ts`: pure table parsing, serialization and source-position mapping.
- `src/markdown/tables/parsed.ts`: `parseTable` for the last few sources, shared by the readers of one keystroke.
- `keystroke-cost.test.ts`: one parse per source and a one-row edit for a keystroke.
- `cell-reuse.test.ts`: a shape change renders only new cell text and moves kept renderings to their new lines.
- `window-listeners.test.ts`: selection and grip drags listen on the window only while they run (the sticky scrollbar's thumb drag does the same).
- `src/markdown/tables/clipboard-formats.ts`: pure copy flavors (Markdown, HTML, `obsidian/table`) of a cell block or a cell's text, and pasted-content parsing.
- `src/markdown/clipboard-html.ts`: the marker of the editor's own copies, and which clipboard HTML a paste converts.
- `src/markdown/tables/tab-separated.ts`: pure splitting of pasted tab-separated text into cells, honouring spreadsheet quotes.
- `clipboard.test.ts`: cell/grid clipboard, selection and stale-paste unit tests.
- `webview.test.ts`: persistent widget, entry and insertion unit tests.
- `test/unit/features/table-wheel.test.ts`: vertical table wheel cancels saved-view restore through plugin wiring; pans and zooms do not.
- `tables-copy.spec.ts` (browser): handle, row, rectangle and single-cell copy shortcuts.
- `tables-scroll.spec.ts` (browser): selected-row wheel scrolling on both axes, with and without Vim.
- `tables-add-buttons.spec.ts` (browser): Obsidian-like 16px add strips; BH-019 horizontal pan on the add-row strip does not serialize/pad.
- `tables-measured.spec.ts`, `tables-a11y.spec.ts` (browser) and `test/vscode/tables.spec.ts`: interactions measured in Obsidian 1.14.4, accessibility tree and keyboard traversal, and native undo in the real editor.
- `tables-vim.spec.ts` (browser): measured source entry, counts, row hops, operators, visual selection, search and Unicode word movement across cells.
- `tables-selection-colors.spec.ts` (browser): selected inline code, bold, links and math colors in dark and light themes.
- `tables-selection-chrome.spec.ts` (browser): active-cell and row-handle selection box visibility.
- `tables.css`: grid, handles, selection and cell editor appearance, bundled through
  `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `document`, `markdown`, `livePreview`, `render`, `commands`,
`menu`, `rpc`; optionally `vim`, `formatting` and `links`. The optional Links
service follows Alt-Enter, Mod-Enter and Mod-Alt-Enter from the focused cell's
own document and caret, and is given the note's text for the definition of a
reference link, which a cell cannot hold.
Provides no service. Listens to
`editor/clearProjection`, `editor/projectSelection`, `editor/activeView` and
`render/changed` (mounted tables re-render their cells, unmounted retained
ones are dropped);
emits `editor/scrollInput` for vertical table wheel input and sends the validated
editor `selectionChanged` notification. The feature switch
is `vscodian.markdown.plugins.tables.enabled`; it has no separate configuration.

## Limits and differences from Obsidian

Save, undo and redo belong to VS Code's TextDocument. Cell selections map to
Markdown offsets for consumers of the editor selection API. Live Preview always
keeps tables rendered, and only the focused cell reveals raw Markdown, but for
a table holding a match the find bar highlights, which shows its source as in
Obsidian (`showSource` in `webview.ts`); drawn again, it opens the cell a caret
was left in (`caret-cell.ts`). A table
inside a block quote is not: its `> ` markers are part of every row, which
the table editor cannot read, so it stays Markdown text (`renderer-match.ts`). A click on
the cell's padding (outside the rendered glyphs) opens the editor at the
nearest edge of the cell text, as in Obsidian; on-glyph clicks still map
through the rendered source. Source mode
shows the full table source. HTML conversion is delegated
to the paste pipeline rather than implemented by the table widget.
Selected cells show their selection background through inline code while keeping
its theme foreground and monospace styling; unselected code keeps its background.
The open cell editor and rectangular grid selections share the same inset accent
selection box; `.table-scroll` overflow would clip a CSS outline.
Text selected in an open cell is drawn by the note's selection layer (the editor service's
`selection`, beside `drawSelection`, which hides the browser's), so its tint, rounded
corners and squared caret side match the note's; `tables.css` hides CodeMirror's own layer there.
A mostly vertical diagonal wheel that Chromium latches to the table moves the
note by instant scrolls from the main thread, not the compositor's; once the
table reaches its side, the rest of that gesture stays latched to the table,
as for any nested scroller.

As in Obsidian, a paste into an open cell whose content is several cells (a
spreadsheet's or a web page's table, a Markdown table, tab-separated text) fills
cells from that one on, adding rows and columns, and leaves the caret in the last
cell written; a table of one cell pastes its text. HTML is converted by the
note's paste first. Other pastes go into the cell. Over selected cells a paste
starts at their first one and they stay selected: one row or one column of data
is repeated over them, tab-separated text (and, over several rows, lines) splits
into cells, and other text goes into each. A cell a spreadsheet wraps in quotes
may hold tabs, line breaks (stored as `<br>`) and `""` for a quote. Pasted
alignments go to new columns, and to every column written when the paste starts
in the header. An `obsidian/table` payload is read first, unless its rows are not
text. Menu paste reads plain text through the host (VS Code's clipboard has no
HTML): Paste reads it as above, while Paste as plain text never reads it as a
table and splits it only at tabs and lines. Shift+Enter stores `<br>`, as measured in Obsidian. Rectangular selections and
keyboard menus on grips are additional capabilities. Generic block insertion and
link-creation submenus are outside this cell menu; editor commands still work.

Normal-mode cell `j`/`k` and `gj`/`gk` hop one row at a text boundary, ignoring
counts; `h`/`l`, arrows, Escape and insert mode retain their existing behavior.
Normal-mode `w`/`W`, `e`/`E`, `b`/`B` and `ge`/`gE` move through words in
row order, wrapping between rows and skipping cells without words. Counts span
cells. Small words use the Vim adapter’s Unicode letter/number classification
(including contiguous CJK); WORDs group all non-whitespace punctuation.
Grapheme endpoints keep surrogate pairs and combining characters whole.
Table edges clamp in the requested direction without adding rows or prose.
Vim resolves mappings and records the original keys before table routing replaces
its normal word landing. Word crossings move the same cell editor to the next
cell so a running mapping or macro continues against that cell's text.
Normal `gg`/`G` and their counted forms close the cell editor and move the outer
caret to the requested source line, clamped to the document. A table-source
destination stays in the outer editor rather than reopening a cell. The buffer
handoff is synchronous so remaining mapped or replayed commands act on the note;
only the old cell editor and adapter teardown waits until Vim finishes the motion.
Deferred outer-source entry requires one collapsed caret, focused content and
settled normal mode. Selection/document changes, blur, mode transitions and
disposal cancel pending entry. For Vim navigation entry only, every delimiter
column opens the last row's first cell at offset zero (the header for a
header-only table); this is an explicit compatibility rule, independent of
ordinary source motion and operator endpoints.

Not matched on purpose: Obsidian hops and abandons operators or visual mode
inside a cell. We keep the dependency's buffer behavior. Leaving a table at EOF
or the start of a note keeps a blank separator, so typed prose cannot be absorbed
into the table. Non-Vim table navigation remains unchanged.
