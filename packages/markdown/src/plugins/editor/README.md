# Editor

Hosts the Markdown editing surface and keeps each panel's selection, scroll and
presentation independent, like separate Obsidian editor panes.

## How it works

The host creates one panel context and RPC endpoint for each native editor panel,
attached to a shared TextDocument session. The webview creates CodeMirror and
provides caller-bound extension registration, clipboard and menu services. The
host also provides `selections` for capture and validation; `editor/selectionMenu`
is an awaited menu-contribution pipeline.
The validated `captureCursor` request returns the active selection end and
its synchronized version for cursor-following host views; projected table
selections return a position in the outer document.
Extensions sort by slot, catalog rank, owner ID and owner-local order in one
compartment. Persistence captures source identity and feature-owned contributions;
transfers flush first and reject a moving document version. A checkpoint
150 ms after the last caret move, edit, fold or scroll (and at once on
pagehide) saves the view with its geometric anchors, so no keypress captures
or measures it. A position restored from it, or carried over with the view, is
not a placed caret, so nothing is revealed there until the reader places one
(`restoredSelection`, `webview/ui/editor-focus.ts`); Back and Forward do place
it, and so does a caret taken over from a text editor (Cursor's Edit mirror marks
the one it hands back `isCarried`). Settings update a
separate compartment so user state survives reconfiguration.
Text-selection edge scrolling uses `vscodian.markdown.editor.dragScrollSpeed`,
a multiplier from 1 to 10 (default 4; 1 restores CodeMirror's original speed).
A selection-style observer starts the shared `EdgeScroll` helper with only
the additional velocity; CodeMirror's own timer continues extending the
selection, preserving word/line drags, Shift/Mod selections and atomic ranges.
The helper reads the current setting on every frame, in either editing mode,
and releases its listeners and frames when the gesture or view ends.
Alt-click adds a caret, and a Shift+Alt drag or a middle-button drag selects a
column, as in Obsidian (`multiple-carets.ts`). On Linux the middle button pastes
the selection clipboard instead, and only Shift+Alt selects a column.
Tab and Shift+Tab never leave the note. They follow Obsidian 1.16.2 (read
there), and the cursor's line decides what they do. On plain quote text, a
callout's title included, Tab
puts every selected quote line one level deeper (` >` after its last marker),
and Shift+Tab, two levels deep or more, takes the last marker off every
selected line that has two; on a one-level quote line Shift+Tab changes nothing
but extra white space around the marker. Otherwise, while Smart lists is on,
every caret's or selected list item moves one step with everything nested in
it, each line once, and the ordered lists it leaves and joins are numbered
again (an item that starts a new level counts from 1). An item's level is one
per tab or four spaces after the quote marks, so one indented by less is beside
the item above it, not in it. Tab leaves an item with no sibling above it in
its list, and a selection whose first item has none; sub-items below a
selection stay unless folded. Shift+Tab takes a step from each line by itself
and leaves a top-level item. Other lines move alone, Tab's step going after
the quote marks. With Smart lists off each selected line moves
alone and no list is renumbered. Inside code (between a fence's lines, or
indented) and frontmatter a
line is text, so `# comment` or `---` there indents like any other line.
Backspace removes one character (or an empty auto-pair, or one indent step in
leading white space) with no list, quote or heading rule, as in Obsidian
1.16.2. Home (Cmd+Left on macOS), with Shift to select, goes first to the start
of a list item's, task's or quote's text, then to the line start
(`line-start.ts`).
Ctrl/Cmd+F opens an in-note find bar at the top right, like Obsidian's
(capture-phase ownership so Vim cannot treat it as page-forward, BH-023;
Ctrl/Cmd+H opens Replace the same way, BH-025). It searches the Markdown
source for the typed text as it stands (no patterns), ignoring case and, as
Obsidian 1.16.2 does (read in 1.16.2), accents:
- an accented Latin or Greek letter, or `ё`, is its plain letter, and so is
  `ø`, `ł`, `đ`, `ð`, `ħ` or `ı`; final sigma and Greek symbol forms are their
  letters;
- `ß`, `æ`, `œ` and `þ` are `ss`, `ae`, `oe` and `th`, and match only as a
  whole (`ss` finds `ß`, `s` does not);
- combining accents after a letter belong to the match, so Replace takes them;
- other scripts compare as written (`か` does not find `が`), except that kana
  and Hangul stored decomposed match their precomposed forms.

**Aa** makes case count and leaves accents ignored (Obsidian's bar has no such
button). Typing finds the first match from the caret, not from the previous
match; Enter and Shift+Enter (or F3, Ctrl/Cmd+G) move between matches,
wrapping, and the field keeps its caret. Alt+Enter or the ≡ button (Find all)
highlights every match until the next step, scrolls to the first and leaves the
current one as it is. As in Obsidian 1.16, otherwise only the current match is
highlighted, with an accent outline, and the selection stays where it was while
the bar is open: a highlighted match shows its source in Live Preview, and the
one scrolled to opens a fold that hides it. A click in the note takes the
highlights off, and an edit inside the current match does too, one just before
or after it does not; after a click the next step still goes on from that
match. The counter reads `current / total` over matches that do not overlap,
stopping at 9999 (a step looks the match up among those found, and an edit to
the note is searched again 150 ms after typing pauses); Shift+Enter walks those
same matches. The field is empty when the bar opens. A selection goes into it
then, or on Ctrl/Cmd+F again after a new one, without its line breaks, and the
match after it becomes current.
Ctrl/Cmd+H (on macOS, where Cmd+H hides the application, Cmd+Option+F,
Obsidian's and VS Code's key there) or the ⇄ button shows the replace row:
Enter replaces the current match and moves to the next (with an empty field it
only moves; the button deletes), Ctrl/Cmd+Enter or Replace all replaces all in
one undo step, the Properties' matches included, and then steps on; Shift+Enter
and Alt+Enter do there what they do in the find field. Escape in the bar closes
it, selecting the current match; with the bar closed, F3 and Ctrl/Cmd+G repeat
the last search from the caret and select each match they go to.
A rendered table or Properties is not redrawn for a match inside it, so such a
match is counted, scrolled to and replaced but shows no outline.
The note has its own size, `vscodian.markdown.editor.fontSize` (8 to 48, default
16: Obsidian 1.14.4's body size, measured in
`docs/obsidian-measurements/font-size.mjs`), and its own line height,
`vscodian.markdown.editor.lineHeight` (a multiple of the size, 1 to 3, default
1.5: Obsidian's 24px at 16px). They replace `editor.fontSize` and
`editor.lineHeight` for notes, which have no effect on them. Nor is
`editor.mouseWheelZoom` read: VSCodian adds no Ctrl/Cmd+scroll zoom, so use
**Set Note Font Size** (DESIGN §15.3). The line height is
a unitless ratio, so every line scales with the size; headings keep Obsidian's
own ratios (1.2, 1.2, 1.3, 1.4, 1.5 and 1.5). Headings are 1.618, 1.462, 1.318,
1.188, 1.076 and 1 times the body (Obsidian's ratios, em-relative), and tables,
properties, footnotes, code, the code-block and table buttons and the line
numbers are all em- or `--text-size`-relative, so one change rescales the whole
note live (the size is an editor theme: CodeMirror measures the lines again, so
the line numbers stay level). By default prose uses the system proportional font, while code keeps the
host's monospace font and property controls use the system UI font. Explicit
font-family choices (including an explicitly selected host default) are preserved.
The rest of the note text follows VS Code's
editor font settings as they apply to Markdown files, so `[markdown]`
overrides count as in the built-in text editor: `editor.fontFamily` (with a
monospace fallback), `fontWeight`, `letterSpacing`, `fontLigatures` (off by
default, as in VS Code) and `fontVariations`. Code is the same size as the text.
Those are native settings (`nativeConfigKeys`), not contributed again;
`font.ts` turns all of them into CSS variables, which `settings.ts` delivers as
an editor theme. The find bar, suggestion popup and sync toast keep fixed
sizes: they are editor chrome, not note text.
The native `editor.cursorStyle`, `cursorWidth`, `cursorBlinking` and
`cursorSmoothCaretAnimation` settings use the same manifest/configuration path.
A measured caret layer keeps block characters readable with VS Code's
`editorCursor.foreground` and `editorCursor.background` theme colours, and
keeps DOM elements in place so movement can animate. Modal plugins inject the
caret's mode and change notifications through the editor service;
`drawSelection` continues to draw selections. Explicit smooth animation applies
to arrow-key and pointer moves (in a modal editor only to pointer moves), while
`on` also animates typing and deletion. Carets sit on whole pixels counted from
the line's text start and blink with VS Code's own timings (a hard 500 ms
blink; 0.5 s smooth/phase/expand for 20 half cycles), measured in the built-in
editor and VSCodeVim (`docs/vim-caret.md`). As in Obsidian, a caret is as tall
as the character's font box and centred in its row (2.5 px in from a 24 px
row's edges), so it sits inside the selection tint, which fills the row's
whole line-height box; with Vim off the native caret always follows this. The
Vim plugin's `vscodian.markdown.vim.caretStyle: vscodevim` keeps VS Code's
carets instead: they fill the whole line box, and the tint leaves the character
under Vim's visual block to it. A modal source that names no `profile` keeps
those VSCodeVim shapes; only VSCodian's own Vim-off source asks for Obsidian's.

The page's first HTML carries the note's first screen (`snapshot.ts`), so its
text is painted before the editor's script has loaded, as in Obsidian. The host
draws the first 80 lines or 8 KB of source that Live Preview draws as plain
lines, with Live Preview's own classes and the settled editor's three gutter
columns, as inert markup (escaped text; no scripts, handlers, addresses or
images), and ends before the first thing it cannot draw exactly: tables,
callouts, images, embeds, math, tags, footnotes, HTML, tasks, a Properties
sheet whose rows it cannot read exactly. The sheet is drawn as its skeleton:
the sheet's own rows, muted, from a line scan of the frontmatter, in the
sheet's classes (`markdown/properties/frontmatter-skeleton.ts`), so the browser
lays out wrapping values, chips and clamped paragraphs as it will lay out the
sheet, at any width, and the text below it is drawn too. The editor mounts beneath it
(`webview/snapshot.ts`); a note whose Properties are stored collapsed gets the
sheet's heading alone, from the flag the host reads from the workspace's
storage and repeats in the `ready` answer, so the two cannot differ unless the
state changed in between (then the layout key drops the snapshot); once every feature has loaded the snapshot fades out
over the editor (100 ms; at once with reduced motion). The editor beneath is
complete and takes input at once, the snapshot never takes pointer events, and
nothing waits for the fade; the swap moves nothing (`test/browser/first-paint-snapshot.spec.ts`
compares every line). The host builds it before a vault's own settings are
known, so the snapshot carries a layout key (`snapshot-layout.ts`) and the
editor drops it at once when its own settings, a search match or a saved view
say the note will not look as drawn. `vscodian.markdown.editor.firstPaintSnapshot`
(default on) turns it off; Source mode, a centred page, right-to-left text, an
inline title and notes without the line-number, change-bar and fold gutters
never get one. Without a snapshot (a restored view, a search match, Source
mode) `webview/opening.ts` marks the page `is-opening` until the features have
loaded and what they drew has been revealed: `webview/styles/opening.css` keeps
room for the line numbers, change bars and fold markers until each mounts, so
the text does not move when they arrive, and what loads late (the Properties
sheet, callouts, tables, math, diagrams, embeds, the line numbers) comes in
once, from partly visible, in 100 ms; widgets mounted again on a scroll never
animate, and nothing animates with reduced motion. The caret is not drawn
inside a block widget, focused or not, so no sheet-tall bar stands at the top
before Properties moves the caret out of the sheet. VS Code shows a webview only once its page has fired `load`, and
a module script's import graph delays that, so a page with a snapshot loads
the editor by `import()` from a small inline script (`webview-html.ts`): the
snapshot is visible as soon as the page's stylesheet is, and host messages that
arrive before the editor's own listener are kept and replayed by
`webview/transport.ts`.

## Files

- `multiple-carets.ts` / `multiple-carets.test.ts`: the presses that add a caret or select a column.
- `selection.ts`: host-held frozen selection snapshots, source coordinates and stale validation.
- `note-link.ts`: the host-only Copy Link for Notes command (clipboard only; it asks to save as Copy Link for Agents does); its text comes from `shared/note-link.ts`.

- `manifest.ts`: core identity, indentation, the note's font size and the native font/caret configuration schema.
- `font.ts`: the note's font size schema and editor font settings to the note's CSS variables.
- `caret.ts`: pure mode/settings mapping to caret dimensions and CSS variables.
- `caret-settings.ts`: validated native cursor fields and manifest keys.
- `caret-view.ts`: persistent caret DOM, modal sources and their cleanup.
- `caret-scroll.ts` keeps up to three lines around the moving caret and leaves room for pinned headings.
- `caret-geometry.ts`: character/glyph/font measurements relative to the scroller; the caret is the character's font box inside its row (`vscodevim`: the whole row, the line box).
- `caret.css`: theme colours, cursor shapes, blinking and movement transitions.
- `caret.test.ts`: native and modal cursor mapping units.
- `caret-view.test.ts`: a modal source's profile and mode changes reach the caret layer, and a variable the new look does not set is cleared.
- `selection-layer.ts`: the drawn selection as in Obsidian: square-cornered rows, each as tall as its line-height box (a heading's padding stays untinted, consecutive lines meet) and as wide as its text. The editor service's `selection` hands it to nested editors (a table cell's), which draw theirs the same way. It is drawn again when the cursor block starts or stops taking its character from the tint, which a change of Vim's caret profile does without any other update.
- `selection-rows.ts` / `selection-rows.test.ts`: a line's visual rows, measured from the browser's layout and tiled to the line box, for the selection, and the row band a line-filling caret takes.
- `selection-shape.ts` / `selection-shape.test.ts`: a line's text joined with its break stub, rows closed against a rendered widget, and list lines tinted from the marker, not the indentation.
- Browser and real-editor specs: `test/browser/vim-caret.spec.ts` (settings), `test/browser/vim-caret-geometry.spec.ts` (graphemes, ligatures, lifecycle), `test/browser/vim-caret-vscodevim.spec.ts` (VSCodeVim's pixel rules and timings), `test/vscode/vim-caret.spec.ts` and `test/vscode/vim-caret-vscodevim.spec.ts` (against the built-in caret).
- `api.ts`: editor, panel, menu, view-state and event contracts; the
  `backgroundUpdate` annotation, which marks a transaction that only publishes
  background work (Live Preview's finished parse) so persistence skips it;
  the `pinnedChromeHeight` facet, through which a plugin that pins chrome over
  the top of the note (the sticky headings) tells a jump how tall it will be
  once the jump's target is the first line below it.
- `pinned-chrome.test.ts`: the tallest contribution is the chrome height.
- `protocol.ts`: schemas for handshake, selection, view state and clipboard RPC.
- `host.ts`: panel registry, editor service and active-context registrations.
- `panel.ts`: per-panel context, session connection and RPC lifetimes.
- `logging.ts`: webview log forwarding over RPC and its host-side receiver.
- `associations.ts`: **Use VSCodian for Markdown in This Workspace**.
- `toggle-text-editor.ts`: **Toggle Text Editor** (Ctrl/Cmd+E) between VSCodian
  and the host default text editor. Capture-phase Mod+E ownership (BH-003) lives
  in `commands/toggle-text-editor-keys.ts`.
- `webview-html.ts`: CSP, scripts and native webview HTML, with
  `<link rel="modulepreload">` hints for the chunks the first view needs
  (`PanelShell.preload`, from `host/feature-chunks.ts`). A note with no
  frontmatter fence gets none for the Properties sheet's own files
  (`PanelShell.preloadWithFrontmatter`: its YAML runtime and markdown-it),
  which the webview loads after first paint for such a note.
- `snapshot.ts`, `snapshot-blocks.ts`, `snapshot-inline.ts`: the first-screen
  snapshot: the note's first lines as inert markup in the page's first HTML.
- `snapshot-layout.ts`: the presentation the snapshot assumes, as a key the
  webview compares with its own settings (`webview/snapshot.ts`).
- `snapshot.css`: its scroller and content, sized as the editor's are.
  `snapshot-layout.ts` also says which gutter columns the settings give
  (`settledGutters`), for the opening's reserve.
- `indentation.ts`: Tab and Shift+Tab commands (capture-phase for Vim NORMAL, BH-040).
- `indent-lines.ts`: moving list items and other lines, for every caret.
- `quote-indent.ts`: quote levels, and what Shift+Tab takes from other lines.
- `item-lines.ts`: the lines a list item takes with it when it moves.
- `literal-lines.ts`: whether the caret's line is code or frontmatter text, where
  the Markdown indentation rules do not apply; `literal-lines.test.ts` covers it.
- `find.ts`, `find-panel.ts`, `find.css`: the in-note find and replace bar, its
  keys and highlights. Its state and matching are `shared/note-find.ts` and
  `shared/find-text.ts`, which Live Preview reads too.
- `find-commands.ts`: stepping, Find all, replacing and closing.
- `find-count.ts`: the `current / total` counter.
- `find-accents.test.ts`: what Find takes as equal.
- `find-keys.ts`: capture-phase Ctrl/Cmd+F Find and Ctrl/Cmd+H (macOS also Cmd+Option+F) Replace (BH-023 / BH-025).
- `find-keys.test.ts`: Mod+F/H mapping, native-field skip, and Vim INSERT's Ctrl+H-only backspace exception.
- `select-all.ts`: stops VS Code's own Select All from undoing the
  editor's Ctrl/Cmd+A (VS Code forwards every webview keydown).
- `copy-selection.ts`: Ctrl/Cmd+C copies, and Ctrl/Cmd+X only copies, the
  browser's selection when it lies in one rendered block (a Mermaid label),
  which CodeMirror never sees; otherwise they act on CodeMirror's selection.
  `copy-selection.test.ts` covers the choice.
- `focus-report.ts`: reports the webview's focus for
  `vscodian.markdown.editorFocus`, which every note keybinding requires.
- `menu-context.ts`: gives the native context menu the selection as it is
  when the menu opens, so a macOS secondary click that selects a word shows
  the selection items, and whether it starts on a heading line
  (`vscodian.markdown.selectionOnHeading`, for Rename Heading…).
- `webview.ts`: view creation and named service/settings/RPC registrations.
- `service.ts`: shared editor facade with caller-bound extension ownership.
- `extensions.ts`: deterministic ordered extension registry.
- `settings.ts`: CodeMirror editor settings, indentation and font presentation.
- `right-to-left.ts`: with right-to-left on, code block lines (marked for the stylesheet, in Source mode too) and inline code stay left to right, and lines are measured each in its own direction.
- `drag-scroll.ts`: configurable extra scroll motion for CodeMirror selection drags.
- `drag-scroll.test.ts`: speed/schema validation, settings reconfiguration, gesture cleanup, the zone ramp and leaving the webview past an edge.
- `clipboard.ts`: validated clipboard RPC client.
- `contributions.ts`: feature-owned view-state validation and restoration.
- `persistence.ts`: view capture, restore and ordinary edit/scroll persistence.
- `persistence.test.ts`: which updates save view state.
- `view-state.ts`: geometric scroll anchoring and presentation restoration; a restored line stays pinned until the reader scrolls anywhere in the scroller. `holdAtTop` pins a jump's target the same way; moving that hold (for the sticky bar) scrolls at once, measuring in the frame it is made in rather than the next.
- `view-state.test.ts`: the reader's scroll and input end the pin, the pin's own corrections do not, every listener is passive, and a held jump target stays below the top margin as content above it grows.
- `keep-below-still.ts`: when a rendered block across the top edge resizes, holds its bottom, so the text below stays still.
- `keep-below-still.test.ts`: which block is held, and by how much the view scrolls.
- `view-transfer.ts`: flushed, version-checked native view transfers.
- `extensions.test.ts`: ordering, owner tie-breaks and retained state units.
- `settings.test.ts`: indentation settings and compartment preservation units.
- `contributions.test.ts`: contribution capture, late restoration and validation.
- `clipboard.test.ts`: clipboard RPC lifecycle units.

## Services, events and settings

Host injects the host services `hostDocuments`, `hostCommands`, `clipboard`, `dialogs`, `settings`, `storage`, `customEditors`, `activeEditor` and `workspace` (a page loaded in Restricted Mode is loaded again when the workspace is trusted, so its remote images and frames are allowed: `registerTrustReload` in `panel.ts`), plus `documents`, provides `editors`, and emits/listens to
`editor/opened`, `editor/closed` and `editor/activeChanged`. Webview injects
`document`, `markdown` and `rpc`, provides `editor` and `menu`, listens to
`document/syncStatus` and `editor/scrollInput` (widget scroll input cancels a
pending saved-position restore), calls `editor/projectSelection`, and emits
`editor/clearProjection` and `editor/modeRestored`. Selection and focus changes notify the
host through the editor channel; the host keeps the
`vscodian.markdown.hasSelection` and `vscodian.markdown.editorFocus` context
keys for the active panel. Core settings include `editor.useTabs` (true),
`editor.tabSize` (4, integer 1–16), `editor.dragScrollSpeed` (4, number 1–10)
and `editor.autosave` (true; read by the document plugin), under
`vscodian.markdown`.

Each panel kernel logs through the window's logger, tagged with the panel ID,
to the **VSCodian** output channel. The webview forwards its logs over
the editor channel (`log`) at warn and above, and at debug too while
`vscodian.markdown.debug.logging` (default false) is on; the host re-checks that
setting before writing a forwarded debug line.

VSCodian is the default editor for Markdown (DESIGN §25.2), so notes open in
it unless `workbench.editorAssociations` says `"*.md": "default"`, which keeps
VS Code's text editor and is never overridden. **Use VSCodian for Markdown in
This Workspace** writes `*.md` and `*.markdown` into the workspace's
associations, keeping its other entries: a workspace that should open notes
in VSCodian although the user settings keep text.

The first time VSCodian starts in a workspace (`vscodian.markdown.firstActivationReopened`
in workspace state), the note in front, if open in the text editor, moves into
it in place: a Codespace or a restored window may open one before VSCodian has
installed or started, and reclaim only judges tab changes after activation.
Only clean text tabs of Markdown files on disk that no association keeps as
text and nobody opened as text on purpose move, and none with
`editor.reclaimTextEditor` off (`src/host/first-activation-policy.ts`). Later, a text tab is the reader's
choice and stays.

`editor.reclaimTextEditor` (`auto`/`on`/`off`, auto meaning on in Cursor
only) is read by the host (`src/host/reclaim.ts`): a note the workspace routes
here that a tool opens in a new text tab (a chat link, a review card), or that
switches into Cursor's own Markdown editor, is warmed and reopened in this
editor. In-place workbench→text (Claude `showTextDocument`) is opt-in via
`editor.reclaimInPlaceTextEditor` (boolean, default `false`); when on, and
reclaim is enabled, those opens — and other→text — are reclaimed too. The line
a chat link names is followed: Claude selects it only after the note is shown,
when its tab may already be VSCodian's, so the transfer reads it from the text
editor it took the note from, and within 10 seconds of an earlier transfer waits
up to 250 ms for it, then looks once more at the text editor, which may have
been restored with the line already selected, before the note stays as text. A
range taller than the window shows its first line, and a line inside a table is
shown again once the table is drawn. Clean
text tabs are closed while the note's VSCodian tab is there (a second link can
have taken its place); dirty text tabs keep their native document and undo.
Explicit native choice (Open as Text, Toggle Text Editor, Reopen With…
when it sets bypass / readerText, Cursor Edit/Chat handoff) is kept there
until its last text tab closes; the kept notes are saved in workspace state,
so a reload keeps them too. With the in-place option on, a first Reopen With
Text without bypass may reclaim (Open as Text / Toggle remain the supported
stay-native paths).
**Toggle Text Editor** (Ctrl/Cmd+E) switches the active note between VSCodian
and the host's default text editor via `vscode.openWith` (`default` ↔
`vscodian.markdown.editor`). Opening as text sets the reclaim bypass, and the
text tab it opens is then kept as the reader's. After `openWith`, the previous
view's tab for the same URI is closed in the active group (clean tabs only),
so the toggle leaves one tab rather than VSCodian + Text Editor side by side
(BH-011 / BH-003). This is **not** Obsidian's Ctrl/Cmd+E (Live Preview ↔
Source). In VS Code and Cursor the unbound **Toggle Live Preview/Source
Mode** command runs this toggle too, so Source mode there is the host's text
editor; a note already in VSCodian's Source mode goes back to Live Preview.
Selection and
caret are not restored across the switch (`vscode.openWith` carries no
range). In a text editor the key is bound only where the toggle acts, a `.md`
file's own editor: a diff editor, an untitled buffer or a notebook cell keeps
VS Code's Ctrl+E (Quick Open) and Cmd+E (Use Selection for Find).

**Open as Text** keeps the text editor. A just-reclaimed note also
ignores repeated tab notifications for 10 s; an explicit native command jump
can still navigate to the next hunk during that interval.

Native text-to-custom transfers carry the selection's start into the exact
destination panel, using LF-normalized offsets for CRLF documents. The range
is also the editor's opening selection, so the first paint is already on the
match instead of the top of the note. Command
selection changes also handle reused text tabs. Late native activation captures
the initial selection even while `openWith` is in flight. Delivery waits for that panel's
link-navigation readiness and uses its existing focus, centered scroll and
caret path. A newer navigation or provider disposal cancels pending delivery;
Cursor Edit handoff leases and explicit text bypasses suppress the bridge.
A direct custom-editor open (the `*.md` association is VSCodian itself) has no text
tab to transfer from. VS Code 1.144 still calls `resolveCustomTextEditorNavigation`
for a Search result about 100 ms after `resolveCustomTextEditor`, and its
`revealRange` reaches the panel through the same reveal path (`navigation.revealPanel`,
then the links plugin's `navigate`), so the match is selected and scrolled to the
top of the viewport below the sticky headings, after the first paint.

`editor.warmTextDocument` (`auto`/`on`/`off`, auto meaning on in Cursor) opens
Markdown `TextDocument`s early: at activation for open notes, on document open,
on file create/change and for git-dirty notes (at most 256 per repository
state change; a newer change of that repository stops the older sweep). Outside
Cursor the file watcher and the git sweep run only while the setting is `on` for
no resource or for a workspace folder. Every
extension-controlled `openWith` into this editor awaits another warm, even
when Cursor's built-in editor already holds the dirty document. The workaround targets Cursor's
custom-editor handoff assertion before `resolveCustomTextEditor` runs.

## Limits and differences from Obsidian

Ctrl/Cmd+E toggles VSCodian ↔ the host text editor, not Live Preview ↔ Source
(an intentional diverge from Obsidian for host integration). Caret and
selection are not preserved across that switch.

VS Code owns text, saving and undo. The core editor cannot be disabled. Feature
state belongs to its contributing plugin; inactive/unknown contribution keys
are retained. Structured clipboard and HTML conversion are owned by their features.
The drag-scroll multiplier covers mouse text selection in the main note editor;
table selection/handles and property reordering retain their existing speed.
The speed curve follows CodeMirror 6's 6 px trigger zone and accelerates further
outside the viewport. CodeMirror
continues selecting at its normal timer cadence while extra scroll motion uses
animation frames. The extra motion ramps in over 250 ms in the zone, so
selecting on the last visible line does not move the note.

In VS Code the note is a webview, and once a drag leaves it the page receives
no events at all (no moves, no mouseup), so CodeMirror never saw the pointer
past the edge: a drag carried out of the note did not scroll. When the
pointer goes silent within 64 px of the top or bottom edge, heading for it
fast enough to have crossed it, the plugin sends CodeMirror a move 16 px past
that edge; CodeMirror's own timer then scrolls and extends the selection
until the pointer comes back. What Obsidian's own window still does and a
webview cannot: the scroll speed past the edge is fixed rather than growing
with the distance, the selection's column does not follow the pointer
outside, a drag out through the left or right edge is not continued, and a
button released outside is noticed only when the pointer returns. No VS Code
API reports pointer events outside the webview, to it or to the extension.

Editor config owns default mode, readable line length (700 px), strict rendered
line breaks, right-to-left direction, tabs and tab size. Changing default mode
does not overwrite an existing pane's presentation. Static commands use the native
webview context section; contextual widgets retain their menu service.

Host actions contribute plain labels to Note Actions (title) and Selection Actions
(context/palette). Selection callbacks receive freshly captured host-held
snapshots. The owner is rechecked after flushing/capture; provider disposal removes
its entries and revokes retained service handles. There are no default shortcuts.

- `actions-api.ts`: title/selection action service contract.
- `actions-protocol.ts`: data-only action messages.
- `actions.ts`: owner registry and native action picker.
- `actions-host.ts`: caller-bound service, panel RPC and context keys.
- `actions-webview.ts`: contextual selection-menu contributions.

Host provides `editorActions`; webview listens to `editor/selectionMenu` and the
action-registry notifications. Callbacks remain in the extension host.

The note's keybindings need `vscodian.markdown.editorFocus`, which the
webview reports through the extension host: a key pressed within a few
milliseconds of focusing the note can still reach VS Code's own binding.

## Precise-jump navigation

**Go Back in Note** and **Go Forward in Note** keep up to 100 locations per
pane in extension-host memory. Links, headings, footnotes, explicit find-next/
previous and API reveals capture the departure selection and geometric scroll
anchor. Typing, scrolling, incremental search text and ordinary Vim movement do
not record. A new jump after Back discards the forward branch. Offsets rebase
through document edits, including delayed records and CRLF source conversion.
Replay is addressed to the same panel and random webview session, checks source
version and interaction generation, and advances only after layout acknowledgment.

- `navigation.ts`: explicit jump observers and nested-jump suppression.
- `jump-history.ts`: bounded source-location stack and edit mapping.
- `jump-protocol.ts`: validated capture, record and replay messages.
- `jump-host.ts`: per-panel ownership, command/context registration and replay.
- `jump-status.ts` / `jump-status.test.ts`: the back and forward arrows on the status bar, shown while a note is the active tab and clickable only where there is a jump to replay (the title-bar arrows show only then).
- `jump-webview.ts`: geometric capture, queued-edit mapping and replay guard.
- `layout.ts`: bounded measured-layout acknowledgment.

The host listens to editor open/close/active and document-change events. There
are no settings or default keybindings for this history. Deliberate agent/API
jumps record by default. Webview recreation keeps the stack; pane close and
extension-host restart clear it. Repeated Back/Forward clicks while a restore is
pending are ignored. Unknown document replacements clear the stack rather than
restore stale offsets. Native cross-file history and Vim's jumplist remain
separate. A failed or interrupted restore does not advance the history cursor.
