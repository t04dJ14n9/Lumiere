# Manual acceptance plan

The owner runs these scenarios, by hand or with computer use, against the
packaged VSIX. Automated tests do not count as manual acceptance or as
Obsidian parity; record parity in `docs/PARITY.md`. The plan is ordered by
plugin. Every command and setting also appears in the inventory at the end.

## Setup

### Build and install into an isolated profile

Never install the extension into an existing VS Code or Cursor profile, and
never open a real vault.

1. Build the VSIX: `pnpm install && pnpm package`. It writes
   `vscodian-editor-<version>.vsix` in the repository root.
2. Copy the fixture vault:
   `cp -R packages/markdown/test/fixtures/vault /tmp/mdwb-vault`.
3. Install into a throwaway profile and open the vault:

   ```sh
   code --user-data-dir /tmp/mdwb-manual/user \
        --extensions-dir /tmp/mdwb-manual/extensions \
        --install-extension vscodian-editor-0.2.1.vsix
   code --user-data-dir /tmp/mdwb-manual/user \
        --extensions-dir /tmp/mdwb-manual/extensions /tmp/mdwb-vault
   ```

   For Cursor use `cursor` with the same flags. Delete `/tmp/mdwb-manual`
   and `/tmp/mdwb-vault` afterwards.
4. Open a note: `.md` files open in VSCodian, the default editor for Markdown
   (see Editor below).
5. Turn on `vscodian.markdown.debug.logging` while testing and keep the
   **VSCodian** output channel open; note any error lines in the
   result.

Change settings at workspace scope (or folder scope in a multi-root
workspace), so the profile's user settings stay clean, and reset each
override after its scenario.

### The fixture vault

`Welcome.md` lists the notes. Each covers one area: `Core.md` (editing,
folding, formatting commands), `Formatting.md` (inline syntax, headings,
quotes, lists, comments), `Links.md`, `Embeds.md`, `Properties.md`,
`Tables.md`, `Callouts.md`, `Math.md`, `Diagrams.md`, `Code.md`,
`Footnotes.md`, `Tasks.md`, `Tags.md`, `Search.md`, and `Target.md` (the
note most others point at). `notes/` and `archive/` each hold a
`Duplicate.md`; `attachments/` holds an SVG, a WebM video and a PDF. The
`.obsidian` folder marks the vault root.

### For every plugin

Unless the section says otherwise, also check:

- **Off and on.** Turn `vscodian.markdown.plugins.<id>.enabled` off with
  the note open: the plugin's rendering, commands, keys and views disappear;
  text, selection, undo history and other plugins' state stay. Turn it on:
  everything returns once, with no duplicates.
- **Two panels.** Open the note in two editor groups: selections, scroll,
  folds and disclosure states stay independent (Properties collapse is shared; a
  newly opened panel starts with the note's folds); edits appear in both.
- **Source mode.** Toggle Live Preview/Source: Source shows plain Markdown
  with no widgets.
- **Undo.** Every edit the plugin makes is one step in VS Code's undo.
- **Obsidian.** Where a step says "as in Obsidian", compare with Obsidian
  on a copy of the same vault and record the result in `docs/PARITY.md`.

The undo requirement above is an acceptance target. Earlier native table tests
only established whole-table integrity and final restoration. The diagnosed
duplicate-shortcut path and pending native granularity verification are recorded
in [tables-diff.md](tables-diff.md); do not mark this requirement passed from
those weaker checks alone.

The `minimal` preset (`vscodian.markdown.preset`) loads only the core
plugins; switching the preset takes effect for newly opened editors.

## Core plugins

### document

Owns the text, saving and history; VS Code's TextDocument is the authority.

1. In `Core.md`, type ASCII, CJK with an IME, emoji and several lines; save;
   undo and redo; run Save and Close, then reopen. Text and disk agree, IME
   characters are not duplicated, save includes pending edits, and undo/redo
   follow VS Code's history. Typing without pausing undoes as one step;
   moving the caret starts a new one.
2. Split `Core.md` into two VSCodian panels and open it as text in a third
   group (**Open as Text**). Edit in each; undo from another. All three show
   one document. Edit the file on disk while it is saved: the editors reload
   it without losing newer text.
3. Save a copy of `Core.md` with CRLF line endings (text editor status bar).
   Edit across lines in VSCodian, save and undo: the file stays CRLF and
   selections do not drift.
4. Reload the window with unsaved changes: VS Code's hot exit restores them.

### editor

The CodeMirror view in a webview panel, its commands and view state.

Cursor Remote SSH handoff regression (use the disposable vault): associate
`*.md` with VSCodian and leave both `editor.warmTextDocument` and
`editor.reclaimTextEditor` at `auto`. Have an agent edit a note on disk, open
it with Cursor's built-in Markdown editor, and make an unsaved edit there.
Let Cursor auto-transfer the note into VSCodian, then repeat with
**Reopen Editor With… → VSCodian**. The custom editor opens without
the `Argument is 'undefined' or 'null.'` assertion, the unsaved text survives,
and native undo still restores the edit. Repeat with a `.markdown` note and
the matching association, and after reloading with the dirty note already
open. **Open as Text** still keeps the text editor during the bypass window.
Setting warming to `off` must stop warm calls; record the Cursor result
separately, since that explicitly disables the workaround.

Claude Code chat reclaim timing (use a disposable vault): associate `*.md`
with VSCodian and leave reclaim/warming at `auto` in Cursor. Click a Markdown
file link in Claude Code chat with the note closed, already open and dirty,
and open in two groups. Compare the interval from the native text tab appearing
to VSCodian appearing against the previous build, recording the Cursor version
and cold/warm cases. A materialized text tab should transfer without waiting
for another `openTextDocument`; the native text flash can still occur because
Claude Code uses `showTextDocument`. Confirm selection handoff and dirty text
survive, **Open as Text** and Cursor Edit/Chat stay native, and a second text
request within 10 seconds stays text. Click a link to a line far down a long
note with tables (`note.md#L316`) with the note closed, open elsewhere in it, and
again within 10 seconds for another line: each time VSCodian shows that line. Repeat the Cursor Markdown transfer
above to confirm its awaited warming still prevents the assertion.

Cursor review hunk navigation (use a disposable note with at least 1,000 lines):
associate Markdown with VSCodian and leave reclaim at `auto`. Include a long
rendered table spanning the first target. Ask an agent to edit passages near lines 930 and 948, then click each hunk card's blue file/open
arrow. Test with the note closed, already open, and open in two groups with
different caret positions. The requested group must focus, center the hunk start
and place the caret there; the other panel must retain its position. Click the
two cards within 10 seconds, repeat with CRLF, and navigate away during a cold
open. Confirm the latest jump wins and no delayed jump steals focus. **Open as
Text** and an active Cursor Edit session must remain native. Record the Cursor
version and whether the gesture exposes a native text selection: direct custom
opens that supply no selection through the public API remain a host limitation.
For an unpackaged development check, launch Cursor with this built checkout's
`--extensionDevelopmentPath` and fresh `--user-data-dir` / `--extensions-dir`;
do not install a VSIX or use the owner's profile.

1. Copy, cut and paste Markdown with the keyboard; paste into a text
   editor: the exact source is copied.
2. Give two panels different selections, scroll positions and modes; reload
   the window: each panel restores its own state.
3. Run **Use VSCodian for Markdown in This Workspace**: the
   workspace `settings.json` gets `workbench.editorAssociations` entries for
   `*.md` and `*.markdown`, other associations stay, and running it again
   changes nothing. The entries name `vscodian.markdown.editor` (not
   `default`). A note opened from the Explorer opens in the VSCodian editor
   without a text editor tab first. **Open as Text** still opens the text
   editor, and that tab is not reclaimed. With `"*.md": "default"` in the
   user settings instead, notes open as text and VSCodian never takes them.
4. In a fresh workspace (no VSCodian workspace state), open a note as text
   before installing VSCodian, then install it: the note moves into VSCodian
   once, in its group and position. Reload: a note opened as text since then
   stays as text.
5. Run **Note Actions** and **Selection Actions** from the palette (with and
   without a selection): a quick pick lists the registered actions.
6. Change `vscodian.markdown.editor.readableLineLength`,
   `vscodian.markdown.editor.rightToLeft`, `vscodian.markdown.editor.useTabs`
   and `vscodian.markdown.editor.tabSize` with the note open: the editor
   updates without reopening and keeps text, folds and selection.
   `vscodian.markdown.editor.defaultMode` applies to newly opened panels.
7. With `vscodian.markdown.debug.logging` on, the **VSCodian**
   output channel shows debug lines from the host and the webview; with it
   off, only warnings and errors.
8. Right-click a selection that spans hidden syntax (bold, a link): the
   menu has Cut, Copy and Paste. Copy and Cut put the exact source on the
   clipboard; Paste of a copied web page section arrives as Markdown, as
   Mod+V does. Right-click in a table cell or a property chip: their own
   menus open instead. Right-click the note's text: Format, Highlight and
   Insert are submenus (bold to inline code; the six highlight colours;
   link), each opening beside its row; VS Code and Cursor list the
   commands' titles (Toggle Bold).

9. Copy `Core.md` repeatedly into a disposable long note (at least 300 lines).
   At the default `vscodian.markdown.editor.dragScrollSpeed: 4`, drag a text
   selection to within 6 px of the top/bottom viewport edge and hold the
   pointer still: scrolling and selection extension continue, substantially
   faster than setting 1. Drag farther past the edge: speed increases. Try
   1, 2.5 and 10 with the note open, including changing speed during a held
   drag; text, selection anchor and folds survive. Repeat in Source mode,
   with Shift-click extension and double/triple-click word/line selection.
   Release inside/outside the webview, switch windows, and start dragging
   existing selected text: extra scrolling stops. Open the same note in two
   panels: only the pane where selection started scrolls. Confirm table
   selection/handle drags and property reordering keep their prior behavior.
   Reset the setting afterwards. Human assessment of the default feel is
   part of this owner-run scenario.

10. Copy Link for Notes (disposable vault with `notes/Note.md`, a file whose
    name has spaces and brackets, and a note outside every workspace folder).
    Select lines 12 to 18 and right-click: the item sits right after Copy Link
    for Agents. Run it: the clipboard holds the selected lines each prefixed
    with `> `, a blank line, `[Note, lines 12-18](/notes/Note.md#L12-L18)` and a
    newline, and a notice says it was copied. Select one line: the link reads
    `[Note, line 12](/notes/Note.md#L12)`. Paste into a note in the same vault
    and click the link: the note opens with those lines selected. Repeat with
    the file with spaces and brackets (the link stays one clickable link, the
    label shows the name without `.md`), with the agent bridge plugin switched
    off or the minimal preset (the item still shows and works; Copy Link for
    Agents does not), and with only a caret (no item on Windows or Linux).
    With unsaved changes the prompt offers Save and Copy, Copy Text Only and
    Cancel, as for Copy Link for Agents. The note outside every workspace
    folder shows a warning and copies nothing. The clipboard is never sent to
    an agent chat. Open the palette: Copy Link for Notes is there beside Copy
    Link for Agents, with no key.

### dialect, render and livePreview

The Markdown syntax, the HTML renderer and Live Preview's reveal-at-caret.

1. In `Formatting.md`, move the caret into and out of each emphasis,
   heading, quote and list: syntax shows only where the selection touches.
   The `# ` of a heading shows only on its line. The setext heading keeps its
   `---` underline visible, faint. `%%comments%%` stay visible, faint (as in
   Obsidian, which hides them only in Reading view). A nested quote draws a
   second, indented bar.
2. In `Core.md`, click Edit on the code and HTML blocks, edit, press Escape;
   move with ArrowUp/Down over a rendered block: the block is crossed as one
   unit. Repeat with a block at the end of the file.
3. Switch Live Preview/Source repeatedly and edit quickly: no duplicate
   widgets or stale output.
4. Copy `Core.md` into an untrusted workspace (**Workspaces: Manage
   Workspace Trust**) and add a `<script>`, an `onclick` attribute, an
   `<iframe>` and a remote image. Nothing executes and no remote content
   loads; typing and saving still work. Links with application schemes
   (`obsidian://`, `zotero://`) stay links in rendered blocks.
5. `vscodian.markdown.editor.strictLineBreaks` on: single newlines in
   rendered blocks no longer break lines.
6. In a disposable vault, repeat the contents of `Formatting.md` and `Code.md`
   until the note spans at least five viewports. Leave the caret in plain text
   near the start. Drag and hold the note's scrollbar thumb into previously
   unseen content; hold its scroll arrows (where available) and page through its
   track in both directions. Headings, emphasis, links and code fences keep their
   Live Preview presentation even while the button stays down. The scrollbar must
   not change the selection, document text or active editor. Release, then check
   wheel scrolling and PageUp/PageDown; keyboard navigation may reveal syntax at
   its new caret. Repeat with Vim on and off and in Cursor; its
   Preview/Markdown chrome must not be mistaken for VSCodian's Source mode.
   Drag a text selection into a new viewport: syntax remains rendered until
   release, then reveals under the selection. Explicit Toggle Live Preview/Source
   still works, and scrolling in Source mode keeps Source mode.

### commands

1. Run Save, Undo, Redo, Close, Save and Close, Open as Text and **Toggle
   Live Preview/Source Mode** from the palette, then save/undo/redo with
   their keys. Each acts on the active panel and flushes pending edits first.
2. Change the active editor group while a command runs: the wrong panel is
   never edited or closed.

### resources and vault

Contained file access and the vault index (Obsidian's metadata cache).

1. In `Links.md`, follow `[[Duplicate]]`: it opens `notes/Duplicate.md`
   (matches under the note's folder first, then shortest path), as in
   Obsidian.
2. Rename `attachments/diagram.svg` outside VS Code: its embeds in
   `Embeds.md` become unresolved within a second; rename it back.
3. Add `"archive/"` to `vscodian.markdown.vault.excludedFiles`: links to it
   still open, but the quick switcher and search no longer list it.
4. Create `Sub/.obsidian/` and `Sub/Inner.md` containing `[[Target]]`: it is
   unresolved there (a separate vault). Remove the marker and reload: it
   resolves. `vscodian.markdown.vault.rootMarkers` changes which folders
   mark a vault.
5. Create a symlink in the vault pointing outside it and embed it: it is
   refused. So are paths with `..` that leave the vault.
6. Close and reopen the window: links resolve immediately (saved index),
   before indexing finishes.

### inspectLayout

Inspect views close VS Code's primary side bar, secondary side bar and panel
(the bottom area with Output, Terminal and Problems), and open the ones that
were open again afterwards. It is a core plugin with no switch, so the "Off
and on" check above does not apply. Use `Diagrams.md` (a diagram's **Inspect**)
and an image's Inspect in `Embeds.md`, then the Vault Graph.

1. For each start, open the Inspect dialog, look at what is open, then close
   the dialog with its Close button, again with Escape, and again with a
   click outside it. After each, the window is as it was before. The starts:
   all three open; only the primary side bar open; only the secondary side bar
   open; only the panel open; all three closed (nothing opens afterwards);
   the panel on the right (**View: Move Panel Right**).
2. The dialog appears at once; the parts close beside it, in well under a
   second. Closing and reopening a part you had open keeps its size.
3. With the Terminal open in the panel and the note focused, close the
   dialog: the focus is in the note, not in the terminal (typing goes to the
   note).
4. With all three open, open the dialog, then press Ctrl+B (the shortcut still
   reaches VS Code) so the primary side bar opens, and close the dialog: the
   primary side bar is still open, not closed again, and the other two are
   back.
5. Open the Vault Graph (**Open Vault Graph**) with all three open: they
   close. Hide and show the graph's tab: nothing changes. Close the tab: they
   come back. Do the same with a note's Inspect dialog open in another group:
   closing one view leaves the parts closed; closing the last opens them.
6. Close the note's tab with its dialog open: the parts come back. Open a
   dialog and run **Developer: Reload Webviews**: the parts come back. Move
   the note's tab to another editor group with the dialog open: the dialog
   stays open and the parts stay closed until it closes.
7. Panel maximized (**View: Toggle Maximized Panel**), then **Open Vault
   Graph** from the palette: while the graph is open the panel is closed; when
   it closes the panel is open again but no longer maximized (the editor is
   visible).
8. Known limit: **Move Editor into New Window** with the note, then Inspect
   in that window: the main window's parts close and stay closed afterwards
   (VSCodian cannot see that window's size change). Reopen them with their keys.
9. Zen Mode is never entered: the window does not go full screen and the
   editor is not centred.

### Plugin management

1. Run **Manage Plugins**: Settings opens filtered to the plugin switches.
2. Run **Show Plugin Status**: every plugin of the active editor is listed,
   failed and waiting ones first, each with its state and kind; choosing
   one opens its switch.
3. With the sample plugin installed (see External plugins),
   `vscodian.markdown.plugins.external` holds its switch; turning it off
   stops it in every panel.

## Feature plugins

### properties

`property.md`, `Properties.md`, a new note without YAML, and two panels.
Reference: the measured Obsidian 1.14.4 spec and `docs/properties-diff.md`.

1. Text and typed values are immediately editable; no generic Edit button.
   Text has an Empty placeholder, numbers accept decimals, checkbox click/Space
   writes a boolean, and dates show as segments (never a browser date input):
   type one through, step a part with Up and Down, pick from the calendar and
   the time list, paste `2024-05-02`, and leave: one undo step. Type icons
   are text, binary, check-square, calendar, clock, list, tags and forward
   (aliases). Exact wikilinks show an internal link and a pencil to edit it.
   Confirm the layout in both light and dark themes and with a narrow panel.
2. From a key input: Tab goes to value, another Tab to that row, then Tab to the
   next row. Enter in a key commits the rename and focuses its value (the pill
   input for lists); Enter in text/number commits and focuses the row. Focused
   rows use Up/Down, Delete removes, Backspace does not, Escape returns to the
   document. Check the last-row/document boundary and Shift+Tab too.
3. **Add File Property** (palette or Mod+;) appends an inline draft and focuses
   its key. Vault-wide name suggestions filter `st` to `status`/`list`; Enter
   accepts the name and focuses the known-type widget. YAML gets `name:` only
   after a valid name. On a note with no YAML, opening a draft and Escape make
   no text/undo change. Escape retains the draft row. Empty or duplicate
   additions/renames retain the typed key, leave YAML unchanged, and show no
   notice. Rename between known names without changing either type preference.
4. List/tag/alias input + Enter adds a pill and keeps focus there. Empty-input
   Backspace focuses the last pill, then Backspace removes it. Enter on a pill
   edits it; x removes it. Tags drop one leading #. Repeat with pending entries,
   duplicate occurrences, IME, and a concurrent list edit from the other panel.
5. Keep a text draft focused (including IME) while the other panel changes
   another row: its element and draft stay. Enter/blur/Mod+S commit. Escape
   cancels the scalar draft and returns to the document. Invalid typed values
   block save; undo restores each actual YAML edit in one step. Rich paste in
   a property inserts plain text into that field, never also into the body.
6. Icon click and row context menu show Property type >, Cut, Copy, Paste,
   Remove. Type submenu: Automatic (inferred), Checkbox, Date, Date & time,
   List, Number, Text, with current preference checked. All choices for tags,
   aliases and cssclasses are disabled. Heading menu: Add file property,
   Sort > Name (A to Z)/Name (Z to A), Clear file properties. Select/copy/cut/
   paste rows, including malformed clipboard input, and verify one undo per
   structural edit. Sort/drag preserve comments and YAML anchors; drag through
   scrolling and drop once, Escape cancels a drag.
7. Set `status: draft` to Number: the widget and mismatch warning change,
   YAML and undo history do not, and no conversion dialog appears. Focus/blur
   the mismatched empty number widget and save: `draft` must remain intact.
   Create `status` in the other note: Number applies there too. Automatic clears
   the registry entry; reopen and check inference. Repeat with two panels and
   a separate vault to verify vault type isolation.
8. Click the heading to collapse. Both panels of that note share the state;
   other notes, including notes in a second vault in the same workspace, stay
   as they were, because collapse is per note (as in Obsidian). Reopen/reload
   the workspace and check persistence: the note is still collapsed and the
   others are not. Expanding restores the values; Mod+; expands the sheet and
   opens a draft. Other plugin disclosures remain per panel.
9. `vscodian.markdown.properties.display`: visible, hidden, source. Off/on and
   source/live-preview toggles keep the native document authoritative. Check
   menu clipboard permissions, native pickers/locales and actual IME with the
   owner's editor; these are not established by the DOM event unit fakes.
9b. `vscodian.markdown.properties.listPreviewCount` (default 0): a tags, aliases,
   cssclasses, or other list shows every item, as in Obsidian. Set N above 0: a
   list with more than N items shows disclosure; raise/lower N and confirm the
   chip preview count updates without rewriting YAML. `sources` is text, so
   this setting does not apply to it.
10. Keep `title` as an ordinary editable text property (WorkVault uses the
    filename stem). Add `decision_confidence_and_supporting_evidence: high` and
    a nested `decision_conf` map with `score`, `rationale` and a `factors` list.
    Add a list of maps too. Each complex value has an editable YAML textarea;
    click blank row/value space and type immediately. Plain text stays inline,
    lists retain pills and a trailing editor, and long keys stay within their
    column with the full name on hover. Repeat in a narrow panel.
11. Define `factors: &f [evidence, risk]`, then use `factors: *f` inside
    `decision_conf`. Its YAML editor must show the resolved list and permit a
    score edit. Commit with Ctrl/Cmd+Enter, save/reopen and undo; unrelated YAML
    stays intact. Unsupported tagged/recursive values show a clear Source mode
    message. `sources` is plain text (see "sources and nested Properties"),
    including `sources: []`: no stacked rows, source links, or id chips.

Daily-note links are deferred because this editor has no daily-note plugin;
per-note collapse (as in Obsidian) is a deliberate limit. In a real VS Code
window, also close a tab with Ctrl/Cmd+W while a date field has focus (the
value must be saved), and type a date with a Chinese input method.

### inlineTitle

Off by default: first check that line 1 is at the top of a note with no
title, then set `vscodian.markdown.plugins.inlineTitle.enabled` to true.

1. The file name shows above the note in both modes, not as document text.
2. Rename with Enter, Tab or blur; Escape or an empty title restores it.
   Names with `/`, `:`, newlines, over 255 characters, or of an existing
   file are refused without touching other files.
3. With two groups on the note, rename: both reopen the new file with their
   own selection, scroll, mode, folds and disclosures.
4. Down from the title focuses Properties; Alt+Down focuses the body;
   Shift+Tab/Up from Properties returns to the title.

### links

`Links.md`.

1. Off the caret, a wikilink shows its label; a plain click reveals its
   source and places the caret (does not navigate). Mod-click opens the
   target in a new tab of the same group and the note stays open, as does a
   middle click; Mod+Alt-click opens it to the side. Selecting across a link
   does not follow it.
2. Follow heading, block (`#^key-point`) and same-note links: the target
   scrolls into view. **Follow Link**, **Open Link in New Tab** and **Open
   Link to Side** work with the caret in link syntax, a reference link
   (`[text][label]`) or a tag (which searches it).
3. With the caret in a link to another note: Alt+Enter follows it in the
   same group, Mod+Enter opens it in a tab of its own that stays open (the
   note stays open too), Mod+Alt+Enter opens it to the side; in a table cell
   the same keys follow the cell's link. In a property value, the Vim `:`
   prompt or the find panel, none of the three keys opens the note's link.
   With the focus in the Explorer, Alt+Enter and Mod+Enter do what VS Code
   does there.
4. `[[Missing note]]` is dimmed; clicking creates and opens the note (in
   `vscodian.markdown.files.newNoteFolder` when set). `[[Home]]` stays
   unresolved (an alias is not a file name), as in Obsidian.
5. HTTPS and mail links open externally; `obsidian://` asks first.
6. **Insert Wikilink** wraps the selection; undo restores it.
7. `vscodian.markdown.links.folderNote` sets the note a folder link opens
   (`index.md` by default); a folder without that note is revealed in the
   Explorer, and an empty value always reveals the folder.
   `vscodian.markdown.links.newLinkFormat` and
   `vscodian.markdown.links.useWikilinks` shape links inserted by
   suggestions and link updates. With
   `vscodian.markdown.links.focusNewTab` off, **Open Link in New Tab** and
   **Open Link to Side** show the note but leave the caret in the source note
   (VS Code's preserveFocus); with it on (the default) the new tab takes the
   focus.

### embeds

`Embeds.md`.

1. The image renders at width 200, the Markdown image at natural size, the
   video plays (with sound and seeking), the PDF shows a card that opens
   the PDF, `![[Target]]` and the `Next steps` section render, and the
   missing file shows a placeholder. A note embedding itself stops at the
   depth limit.
2. The caret on an image shows its source with the image kept below it
   (alone on its line) or right after it (in text), as in Obsidian 1.12
   (owner request 2026-11-21); move the caret away and only the image
   shows. Click an image: nothing moves
   while the button is down; on release it is selected (outlined), its
   source above it, and a block image stays under the pointer.
   `+` and `-` resize it in 25 px steps (`-` stops at 20 px) and write the
   width (`![[diagram.svg|225]]`) in the shown source, `0` removes the
   width, Enter selects the file name, Tab the width, Backspace removes the
   embed, Escape lets it go. A double-click opens the inspector and it
   stays open, for an image alone on its line and one in a sentence
   (which moves along its line on the first click). Down from the line
   above `- ![[diagram.svg]]` puts the caret in the image's source. The
   arrow keys move through an image's source as through a link's.
3. Click the ⤢ button beside an image: the inspector opens. Fit/actual
   size, zoom buttons, + − 0 1 keys, Mod-wheel, pan, Escape; focus returns
   to the button.
4. Tick a task inside the embedded `Next steps`: only
   `notes/Project plan.md` changes. Links inside embeds open relative to
   the embedded note.
5. In an untrusted workspace, remote images do not load.
6. **Insert Embed** wraps the selection; undo restores it.
7. HTML (issue #831; in a disposable vault, in a trusted window; needs a
   self-contained `diagram.html` with an inline script that changes the page
   on a click, and a note `Html.md` with `![[diagram.html]]`,
   `![[diagram.html|600x200]]`, `![[diagram.html#height=480]]`,
   `![alt](/diagram.html)` and a fenced block `html-embed` with
   `file: diagram.html` and `height: 300`): each shows a card with the file's
   name, **Open** and **Open as Text**, no frame, and the same small height;
   scrolling the note past and back moves nothing below a card. **Open as Text**
   shows the file's source in a text editor. **Open**, and a link
   `[Open](/diagram.html)`, open the page in VS Code's Integrated Browser (VS
   Code 1.147 and later): the click changes the page, and editing and saving
   the file reloads it. **Open Link to Side** on the link opens it beside. In
   Cursor, or a VS Code without the Integrated Browser, the same links open the
   file as text. `![alt](../../outside.html)`, a file outside the vault, shows
   the missing-file placeholder. The Edit button of a block reveals its
   Markdown. In an untrusted workspace (Restricted Mode) each card also says
   "Interactive HTML is disabled in Restricted Mode", and **Open** opens the
   file as text. Record whether `workbench.action.browser.open` with the file's
   address opens the file beside (Open Link to Side).
8. Zoom: hover an image in a block and in a sentence: `−`, `100%`, `+` and
   Fit show in the frosted bar left of ⤢ (an image under 100 px wide or
   80 px high shows only ⤢; at a 40 px note font, under 250 by 200 px).
   `+` zooms from the width the image shows
   (`|200` and `![alt|120](a.png)` of a 40 px picture both count), `−`
   steps back, the `100%` button and Fit return to 100 %. A plain wheel
   scrolls the note; Ctrl or Cmd with the wheel zooms the image where the
   pointer is, and a zoomed image wider than the column scrolls sideways
   inside its box. The zoom survives scrolling the image out of view and
   back. Include the same file twice with the same link: zooming either
   one zooms both (a link shows one zoom); with different written widths
   each zooms on its own. Sort a table with the same image in two rows,
   and reveal a callout holding a zoomed image: the zoom stays. Click the image:
   `+`, `-` and `0` still resize it in the source as before (from the
   zoomed width). On a 120 px image the bar wraps into rows inside the image
   and none of it is cut off; zoom it out to 25 %: the buttons stay, whole and
   clickable, in a box that keeps 100 by 88 px. Zoom a column-wide image to
   150 %, scroll far away and back: it has the same size. Reopen the note:
   images are at 100 %.
9. Bases block (in a disposable vault: a note `Hub.md` whose body is a fenced
   `base` block with `filters:` / `  and:` / `    - file.hasLink(this.file)`
   and `views:` / `  - type: table` / `    name: Backlinks`, and two notes
   that link `[[Hub]]`): the block shows a table of the two linking notes,
   not the YAML, and clicking a name opens that note. Put the caret in the
   block, or press its Edit button: the YAML shows; move away: the table.
   Change `table` to `cards`: the block shows cards. Embed `Hub` in another
   note: its block there still lists Hub's backlinks. Break the YAML (`views:
   [`): the block says "Unable to parse your base file". Open a note with no `base` block
   and no `.base` embed: the page fetches no Bases chunk (Developer Tools,
   Network).

10. PDF (a note with `![alt](paper.pdf)`,
    `![[paper.pdf#page=1&rect=…|300]]` for a box over some text of the page,
    and `> [!PDF|red] [p. 1](paper.pdf#page=1&selection=…)`): the first is the
    same card as `![[paper.pdf]]`; the box shows exactly that part of the page,
    sharp; hovering it shows **Open PDF**, and it or a double-click opens the
    PDF at the box; the callout is red with a highlighter. Changing
    `vscodian.pdf.linkColors` recolours it at once. **Open PDF** on a page
    embed of a `selection=` link highlights the passage.

### onlineVideos

`Videos.md`.

1. In a trusted workspace the two tweet links show the tweet, in the VS Code
   theme (light or dark), grow to the tweet's height and do not scroll; the
   link in text stays a link. Clicking a name or a link in the tweet opens
   the page in the external browser.
2. The YouTube link, and a link to any other site (Spotify, Vimeo,
   Bilibili), show `failed to fetch image`, as any link that is not an
   image does. YouTube is not embedded: its player showed Error 153 in VS
   Code 1.147.
3. Put the caret on a tweet line: the Markdown shows; move away: the tweet
   returns.
4. Switch the theme and reopen the note: a tweet follows it.
5. In an untrusted workspace the tweet links are cards with an **Open on X**
   button, which opens the tweet in the external browser, and a note that
   embeds are off; no request reaches the site.

### pagePreview

1. Hold Mod over an internal link in `Links.md` for about 300 ms: a preview
   opens; moving into it keeps it, leaving closes it.
2. With the caret in a link, run **Preview Link at Caret** from the Command
   Palette: the preview opens with the focus in it; Escape closes it and
   returns focus. Alt+Enter no longer previews: it follows the link.
3. Move quickly between links: a late preview never replaces a newer one.
   Editing the note closes the preview. Tasks in previews are read-only.
4. Preview a long note with a fenced block spanning character 12,000.
   Scroll to the final line. The fence is complete, and the text after it
   remains reachable. Repeat near the bottom of a short window.
5. Press Escape during the hover delay. No card should appear.

### tables

`Tables.md`.

1. Click the cell with bold and italic text: all its inline Markdown stays
   visible, even after moving the caret past the formatting. Only that cell
   shows source; focus elsewhere restores its render. Live Preview never
   reveals the entire table; Source mode does.
2. Tab/Shift+Tab wrap between rows. Shift+Tab in the first header cell adds an
   empty header row above; Tab in the final cell appends one row;
   Enter in the final row appends one row in the same column. ArrowDown at the
   bottom leaves without adding a row; ArrowUp from the adjacent line returns
   to the last row in the same column. Left/Right cross cells only at text edges.
3. Type `x|y\z`, spaces and Markdown in differently aligned cells; each edit
   rewrites aligned source, expands delimiters and stores the pipe as `\|`.
   Native undo restores the edit and its padding together. Keep Shift+Enter's
   existing `<br>` behavior; compare it separately because the probe did not
   verify that behavior in Obsidian.
4. Select a range by dragging or Shift+arrows; copy, cut and paste it.
   One undo restores each operation. Click a column grip, press Cmd+C on macOS
   or Ctrl+C elsewhere, and paste into a spreadsheet (it takes the HTML table)
   and into a note (a Markdown table). Repeat with a row grip, a rectangle, the
   cell menu's Copy and VS Code's Edit > Copy. One selected cell copies as its
   text. Copy keeps the selection, focus and note unchanged.
   Over a selected column, Tab and Shift+Tab keep it selected while an outline
   moves. In a two-line cell, copy with only a caret on the second line and
   paste at a caret in another cell and in the note: a line of its own. The
   block's menu has Delete selected cells, which removes as Backspace does.
   Select only text inside a cell and copy: only that text reaches the clipboard.
   One undo restores each operation.
   Include inline code (for example `git.tencent.com`), bold, links and inline
   math in selected header and body cells. In dark and light themes, the blue
   tint continues through code without opaque holes; all text stays readable.
   Move or clear the selection: unselected code regains its theme background.
5. Run **Insert Table** and every **Table:** command (insert, delete and
   move rows and columns, align, sort) from the palette and the menu.
   The cell menu has all Row/Column actions, with impossible moves disabled,
   both sort directions, plain-text Paste and Select all (cell text or grid).
6. The add-row + is below the focused table; the add-column + appears beside
   it on hover. Each adds one row/column and focuses its new cell. Compare the
   clicks separately: the Obsidian probe did not verify their effect.
7. Drag a row and a column handle while scrolling; drop once: exactly one
   move. Escape cancels a drag.
   Each header/first-column cell has its own grip. A plain grip click selects
   the axis without opening a menu; Enter and right-click expose its actions.
8. With Vim on, move between note and cells in normal and insert mode. Repeat
   with two panels, IME and external cell edits; selection and typed whitespace
   survive aligned rewrites without creating a second history.
9. In a disposable copy, use a header cell `每个环境共用 hello中文 café`,
   followed by `next word`; include an empty body cell and `last,value`.
   In normal mode, `w` visits offsets 7 and 15, then the next cell at zero;
   `e` first reaches the final character of each word. `w`/`W`, `e`/`E`,
   `b`/`B` and `ge`/`gE` cross cells and wrap rows, skipping empty cells.
   Counts span cells; WORD motions include punctuation. At the table edges,
   repeated motions stop without edits. Check `dw` and visual `vw` remain in
   their current cell, and insert-mode letters still type normally.
10. In a disposable note, put a wide, many-row table between several screens
    of prose. Select a middle row with its grip and release the pointer. With
    the pointer over the selected cells, wheel/trackpad up and down: the note
    scrolls in both directions while the row stays selected. Repeat with Vim
    in NORMAL mode, a selected column, a rectangle and an active cell editor.
    Horizontal trackpad and Shift-wheel gestures move the table horizontally
    without moving the note vertically. Drag selections and grips near all
    four visible edges: vertical note and horizontal table EdgeScroll still
    work; release stops auto-scrolling. Cell edits, handles and menus still work.
11. In that note, pause over a table, then turn the wheel one tick at a time,
    followed by a rapid burst. The first tick and the later ticks animate
    smoothly; no initial jump or lost burst distance. Pause and repeat in
    both directions, with and without a selected row or active cell editor.
    Repeat starting over prose and immediately after restoring a pane.
    Scroll from the table into prose under a stationary pointer: there is no
    abrupt change from jumping to smooth movement. Reverse during a burst,
    then interrupt with a click, typing, a scrollbar drag or heading navigation:
    the old table destination must not pull the note back. Check two panels
    independently. With the OS reduced-motion preference on, forwarded table
    ticks move immediately. Repeat a precise trackpad gesture and confirm that
    small deltas accumulate, and that horizontal/Shift-wheel and zoom retain
    their existing behavior.
    Near either note edge, send a rapid outward burst while the note is still
    animating toward that edge: later ticks retain native ancestor chaining
    and the original animation finishes. Try tiny fractional trackpad movements
    in both directions: intermediate motion must not cut the destination short.
    Restore a pane with delayed image/font/math layout, immediately wheel over
    a table, then let content above the saved anchor resize within 1.5 seconds:
    saved-view correction must not pull the note back. Horizontal/Shift-wheel
    and zoom over a table must not cancel that restore through the table hook.

### callouts

`Callouts.md`.

1. Titles, icons, bodies, nesting and the default fold states match
   Obsidian. Click a foldable title to toggle; scroll away and back: it
   stays. Reload the window, or open the note in a second group: each
   callout starts as the note says again (`-` closed). Clicking the link in
   a title follows it without folding.
2. With the caret inside, the source shows and edits normally.
3. **Insert Callout** wraps the selected lines, and a caret after text on its
   line; a collapsed caret with only whitespace before it (column 0, indentation
   or an empty line) inserts a Title/Contents callout template at the caret,
   leaving the rest of the line below it. Check
   that `NOTE` is selected and one undo removes the insertion.

### math

`Math.md`.

1. Formulas render; the caret reveals only the formula it is in. `$5 and
   $10` is not math. Invalid TeX shows an error and the note stays
   editable.
2. **Toggle Inline Math** twice round-trips the selection; **Insert Math
   Block** inserts a block.

### diagrams

`Diagrams.md`.

1. Both diagrams render; the invalid one shows an error and stays
   editable. The theme follows VS Code's light or dark theme.
2. Turn the plugin off: the fences show as code; on: they render again.
3. Zoom: hover a rendered flowchart: `−`, `100%`, `+` and Fit show left of
   Inspect, Copy and Edit and hide with them (and show for a keyboard focus
   on them). `+` goes to 110 %, then 125 %; `−` steps back; the `100%` button
   goes back to the starting zoom; Fit on a diagram wider than the note's
   column shrinks it to the column, and on one that already fits sets 100 %.
   At 25 % `−` and at 400 % `+` are disabled. A plain wheel over the diagram
   scrolls the note; Ctrl or Cmd with the wheel (or a pinch) zooms it where
   the pointer is, and the text below moves with it. A zoomed diagram wider
   than the column scrolls sideways. Scroll the diagram out of view and back,
   and switch the colour theme: it keeps its zoom. Edit its source: it
   starts at the default again. Close and reopen the note: every diagram is
   at the starting zoom, and the file is unchanged. Change
   `vscodian.markdown.diagrams.zoom` to 150 with the note open: diagrams that
   were not zoomed go to 150 % at once and the zoomed ones stay.
4. Inspect a flowchart with several nodes in a saved note inside a workspace
   folder. Select one node's label in the inspector, right-click it: the menu
   offers Copy Link for Agents and Copy Link for Notes and none of Format,
   Insert or Look Up. Run Copy Link for Notes: the clipboard holds that
   label's text quoted, and the link names the fence's lines. Select two
   nodes, or none, and run Copy Link for Agents from the command palette: the
   whole diagram's source is referred to. Select one label and run it from the
   palette: that label is.
   Close the inspector: the note's right-click menu and a label selected in
   the note behave as before. Repeat with a diagram in a callout that also
   holds a second diagram: each refers to its own fence. In a diagram of an
   embedded note (`![[Other]]`), with a passage selected in the note behind:
   the right-click menu offers neither link, and Copy Link for Agents from
   the palette copies nothing.

### codeBlocks

`Code.md`.

1. Fences are highlighted with a language label and, on hover, a Copy button
   in the opening fence line; Copy yields the code without fences. Clicking a
   token places the caret at that character.
2. Moving the caret into and out of each block moves no line: only the fence
   text appears and disappears. Typing in a fence keeps highlighting; the
   unlabelled fence, indented code and tilde fence stay readable.

### footnotes

`Footnotes.md`.

1. References show as superscript numbers in the text colour, LaTeX paper
   style (not Obsidian's look, by owner decision): `[^1]` is 1, `[^note]` 2,
   `^[Inline text]` 3 and the repeated `[^1]` 1 again, tight against the
   word. Inside a rendered block (table, callout) they look the same. A
   selection over them, Ctrl+A included, keeps the numbers; a caret inside a
   reference shows its faint source, and moving away renders it again.
   Hovering or focusing one previews the rendered footnote; Escape closes
   it. Clicking jumps to the definition (an inline footnote puts the caret
   in itself).
2. Definitions show the same number before their text, a little smaller
   than the note; with the caret on the marker, the faint `[^label]:`
   source shows. The indented continuation belongs to the same footnote.
3. **Insert Footnote** adds a fresh label at the caret and a definition at
   the end, keeps the caret after the reference and opens a popover under
   it that edits the definition, as Obsidian 1.14 does: typing goes to the
   definition, Enter continues it on a new line, Escape or a click
   elsewhere closes it, back at the reference. Undo removes both.
4. With two panels, insert in one and undo there: both converge with no
   extra undo step.
5. References inside a callout or an embedded note behave the same.

### tasks

`Tasks.md`.

1. Click checkboxes: only the status character changes. Done tasks
   (`[x]`) show a ticked box and muted, struck-through text; custom statuses
   like `[/]` and `[-]` show a ticked box and normal text. Both look the same
   in the note and in the embedded `Next steps`, as in Obsidian's default
   theme. Each task's line and checkbox carry `data-task`, so a CSS snippet
   can style custom statuses.
2. **Toggle Checklist Status** and **Cycle List Checklist** act on all
   selected lines; a selection ending at column zero includes that line.
3. Change a task in the other panel, then click the stale checkbox: the
   edit is refused.

### tags

`Tags.md`.

1. Inline and YAML tags render as tags; `#123`, the URL fragment and
   `#code` do not. Clicking a tag lists the notes using it; `#idea` and
   `#Idea` are one tag; a parent tag includes its children.
2. The VSCodian activity-bar container's **Tags** view (collapsed until you open
   it, and reading no vault until then) nests `area › tags › nested` with note
   counts, parents open and most used first; turning nesting off gives a flat
   list.
   `vscodian.markdown.tags.viewSort` (`frequency`, `frequencyReverse`, `name`,
   `nameReverse`) and `vscodian.markdown.tags.viewNested` change it; the view
   title menu runs `vscodian.markdown.tags.sortByFrequency`,
   `vscodian.markdown.tags.sortByFrequencyReverse`,
   `vscodian.markdown.tags.sortByName`, `vscodian.markdown.tags.sortByNameReverse`,
   `vscodian.markdown.tags.enableNested`, and `vscodian.markdown.tags.disableNested`.
   The checked sort item shows the order that is on, and choosing it moves to the
   next order; check each of the four.
   Typing a new tag without saving adds it within a second.
3. **Find Tag…** (`vscodian.markdown.tags.find`, the view's search button or
   the palette) lists every tag with its count, most used first. Type part
   of a tag: the list narrows. Pick one: the notes using it are listed, as
   after a click on its row.
4. In a throwaway vault, right-click a tag's row: **Rename…** and **Move
   to…**. Click one row, press Down, then F2: the box names the second row
   (F2 reads the focused row through an argument outside VS Code's API). Rename a parent tag: its children move,
   the `tags` property keeps its comments and quotes, and the view selects the
   new row. Press Undo in one of the changed notes and check that VS Code
   takes the whole rename back, also for notes that were not open. Rename onto
   an existing tag: a question comes first. Drag a row onto another tag, then
   onto the empty area.
5. Right-click a tag in a note, in Live Preview and in Source, and in an open
   table cell: **Edit Tag** selects its name.

### suggest

1. Type `[[Tar`, `[[Target#`, `[[Target#^` and `#ar` in any note: notes,
   aliases (`[[Ho` suggests `[[Welcome|Home]]`), headings, blocks and tags
   are offered; Enter inserts without duplicating `]]`.
2. Link, heading and block suggestions (the `[[` lists) do not open in code
   (inline, fenced or indented) or frontmatter. Tag suggestions do: `#ar`
   opens the list in inline and fenced code and in source-mode frontmatter, as
   in Obsidian 1.14.4 (see the Tags README).
3. Type `[[^^` and a word from a paragraph of another note that has no
   `^id`: the paragraph is offered with its note's path; Enter inserts
   `[[Note#^xxxxxx]]` and the other note gains ` ^xxxxxx` at the paragraph's
   end. Picking a paragraph of the note being edited adds the id there, in
   the same undo step. The paragraph being typed in is not offered.

### search

`Search.md`.

1. Each `query` block lists matching notes; the invalid query shows an
   error. Edit a matching note without saving: results refresh.
2. Rows mark every match and each result shows its count. Fold a result with
   its arrow (Ctrl/Cmd-click: all); it stays folded after the refresh. Click a
   row, a property row (`tag:`, `[name]`) and a file's header (not its arrow): the note opens at
   that place. Ctrl/Cmd-click and middle click open a new tab.
3. Turn the plugin off: the blocks show as code.

### outline

1. With a VSCodian note active, the VSCodian side bar's **Markdown Outline** lists its
   headings collapsed until the caret enters a section. Only that heading's
   ancestor path stays open. Clicking a heading moves the caret there, and
   the current section is selected as the caret moves. Set
   `vscodian.markdown.outline.expandMode` to `all` to start every parent
   expanded and only select on follow.
2. In the text editor, Markdown Outline stays in the VSCodian side bar and says
   to open a note in VSCodian; VS Code's Outline lists headings once.
3. Use **Collapse All** in Markdown Outline's title bar, then **Expand All**.
   All branches expand, including a note nested from `#` through `######`.
   Expand All preserves the selected item without focusing a heading.
4. Open the title's **...** menu. **Follow Cursor** starts checked. Turn it
   off, move the caret between sections and click a heading: the selection
   no longer follows movement, while the click still navigates. Reload the
   window and confirm the setting stays off. Turn it on and confirm the
   current section is selected immediately, with focus remaining in the note.
5. With following on, switch notes and switch between two panels of the same
   note with different cursors. Edit or add a heading, hide and show the view,
   and confirm it selects the current panel's section after each change.
   A selection extending across sections follows its active end. Also check
   a CRLF note and a caret in the preamble before its first heading.
6. Press **Ctrl+Shift+O** (**Command+Shift+O** on macOS), or run **Markdown
   VSCodian: Go to Heading…**. The Quick Pick shows parsed heading titles,
   levels and parent titles in document order. Search a title and accept it:
   the active VSCodian panel navigates to that heading. Escape does not move
   the caret. Check duplicate titles, quoted headings, Setext headings,
   unsaved heading edits and a note with no headings. Fenced code and
   frontmatter content do not appear as headings.
7. Open the same note in a plain text split and switch repeatedly between
   the two panels without editing. VSCodian's shortcut opens Go to Heading;
   the plain text shortcut and native Outline show built-in Markdown symbols
   once. In the VSCodian panel the native Outline stays in the Explorer,
   which VS Code fills from the same symbols (1.142 or later). An open heading picker must not jump if the document is
   edited or a different panel becomes active before accepting it.
8. Press **Ctrl+Alt+O** (**Control+Command+O** on macOS) twice: Markdown Outline
   hides, then reappears and receives focus. Use **Move View** to place Markdown
   Outline in the secondary sidebar, then in the panel, and repeat. Each
   toggle targets Markdown Outline at its current location and leaves the other
   views visible. Also check a container containing only Markdown Outline.
9. In VS Code 1.142 or later, turn the plugin off: VS Code's **Outline** lists
   the note's headings, breadcrumbs show the caret's section, and
   **Ctrl+Shift+O** opens VS Code's Go to Symbol on them. Open a PDF, then go
   back to the note: the Explorer's sections never change, because VSCodian
   never hides the native Outline.

### backlinks and outgoingLinks

Both are on by default, as Obsidian's core plugins are, and live in the
VSCodian activity-bar container. Turn off
`vscodian.markdown.plugins.backlinks.enabled` and
`vscodian.markdown.plugins.outgoingLinks.enabled` in step 9.

1. Open `Target.md`: **Backlinks** lists Links, Welcome and Search with a
   context line each, and **Unlinked mentions** lists notes that mention
   "Target" without linking. The status bar shows the backlink count.
2. Click a context line: the note opens at the link.
3. **Forward Links** (Obsidian's Outgoing links) for `Links.md` lists what it links to in the order
   written, `Missing note` in its place with a new-file icon; a click on it creates the note.
   The two links to `papers/a.pdf` of step 6 name `p. 3` (the second with the
   quoted passage too), without a question mark, and a click opens that page.
4. Edit a note to add a link without saving: both views update; closing
   without saving reverts them.
5. Switch to the note's text editor: both views follow the note, and the
   status bar's backlink count hides until a VSCodian note is active again.
   Switch to another file: the views say what they wait for.
6. In a window where no note has been opened, open `papers/a.pdf`, which
   `Links.md` links as `[p. 3](papers/a.pdf#page=3)` and
   `[quote](papers/a.pdf#page=3:~:text=…)`: **Backlinks** lists `Links`
   with a line for each link, naming `p. 3` and, for the second, the quoted
   passage, and a link with a page only is listed too. The status bar shows the
   count of notes, and there is no **Unlinked mentions** section. Click a
   line: the note opens at the link. Switch back to a note: its backlinks
   return.
7. In the same note add links to page 1 of `papers/a.pdf` ending in
   `#page=1&selection=0,0,0,8`, `#page=1&color=red&rect=50,600,300,700`,
   `#page=1&viewrect=50,50,200,100` and, for a PDF with a saved annotation,
   `#page=1&annotation=<its id, such as 12R>`: the PDF shows the numbered text
   filled, and each box as a dashed outline (the red one red). Click each link
   in the note: the PDF scrolls to its place and flashes it. Change a colour in
   `vscodian.pdf.linkColors` with the PDF open: its highlights repaint at once.
   A box reaching past the page is cut at the page's edge.
8. Add the properties `up: "[t](Target.md)"`, `see: "about [[Target]]"` and
   `cover: "![[Target]]"` to a new note: only `up` is a link. **Backlinks** of
   `Target`, **Forward Links** of the new note and the graph all show that one
   link and no other, and renaming `Target.md` updates it and leaves the other
   two values as they were.
9. PDF in one editor group, `Links.md` in another: click its `p. 3` link. The
   open PDF goes to the page, no second tab appears, and typing still goes into
   the note. Do the same from **Forward Links** and from the note's text editor.
   Close the PDF, open another PDF beside the note and click: it opens in that
   group. Mod-click and middle click do the same; Mod+Alt-click opens a second
   copy to the side.
10. With the PDF in front, click a line under **Backlinks**: the PDF stays, the
   note opens in the group that has it (else beside), the place flashes, the
   PDF keeps the focus and the list stays, so the next line can be clicked.
   Check **Only This Page** in the view's **…** menu: the list and the counts
   follow the page you scroll to, and links that name no page are hidden.
11. Turning the switches off hides the views.

### settings commands

1. **Open Settings**: Run Open Settings from the palette with no editor open: the Settings UI shows with the search `@ext:t04dj14n9.vscodian-editor`.
2. **Set Note Font Size**: Run it: the box shows the current `vscodian.markdown.editor.fontSize`; type 20 and Enter, the open note's text, headings and line numbers grow at once and the Settings UI shows 20; 7 or `abc` is refused; Escape changes nothing.
3. **Toggle Line Numbers**: Run it twice: the gutter hides and shows, and `vscodian.markdown.plugins.lineNumbers.enabled` in the Settings UI follows each run.
4. **Toggle Readable Line Width**: Run it twice: the note's width limit switches, and `vscodian.markdown.editor.readableLineLength` follows.
5. **Toggle Mermaid Diagrams**: With a mermaid block open, run it twice: the diagram turns to source and back, and `vscodian.markdown.plugins.diagrams.enabled` follows.
6. **Toggle Inline Title**: Run it twice: the title above the note shows and hides, and `vscodian.markdown.plugins.inlineTitle.enabled` follows.
7. **Toggle Vim Mode**: Run it twice: Vim mode and its caret turn on and off, and `vscodian.markdown.plugins.vim.enabled` follows.
8. **Vim caret style**: With Vim on, set `vscodian.markdown.vim.caretStyle` to `obsidian`, `vscodevim`, and `codemirror`; the caret shape follows each choice (see `docs/vim-caret.md`).
9. **Change Setting…**: run it and pick any setting; booleans flip, enums open a list, numbers and strings an input box (numbers are checked against the setting's range), lists open the Settings UI on that key.

### quickSwitcher

1. **Quick Switcher** with an empty query lists recent notes. `Dest`
   finds `Target` by its alias; Enter opens it.
2. A new name creates the note (in the new-note folder).
3. Open an image from the switcher, then run it again with an empty query:
   the image is listed with the recent notes.
4. Type `Target`: Mod+Enter opens it in a tab that stays open, Mod+Alt+Enter
   opens it to the side. Type `Targ` with `Target` selected: Shift+Enter
   creates `Targ`, Mod+Shift+Enter creates it in a tab of its own. In VS
   Code's own Go to File (Mod+P), Mod+Enter still opens to the side, and in
   a note Mod+Enter still opens the caret's link in a new tab.

### wordCount

1. The status bar shows words and characters; with a selection, those of
   the selection. CJK characters count one word each.

### linkUpdates

1. Rename `Target.md` to `Goal.md` in the Explorer: a dialog asks to update
   links in the notes that link to it. Accept: links (with aliases,
   headings and blocks) now point at `Goal`. Decline: nothing changes.
   **Always Update** updates them and sets `linkUpdates.mode` to `always`
   in the folder's `.vscode/settings.json` (not the user's settings), so the
   next rename does not ask. In a vault whose `.obsidian/app.json` has
   `alwaysUpdateLinks: false` the dialog shows the same way, and the saved
   `always` then wins over it.
2. `vscodian.markdown.linkUpdates.mode`: `always` skips the dialog,
   `never` changes nothing.

### stickyScroll

Use the disposable vault's `Core.md`. Under **Child heading**, paste enough
paragraphs to fill two screens; add deeper headings through level 6 with more
paragraphs. Keep **Formatting section** as a following sibling.

1. With `vscodian.markdown.plugins.stickyScroll.enabled` unset (default on), scroll
   under nested headings: scrolled-away **Core acceptance**, **Folding section**
   and **Child heading** appear as compact rows at the top. At the document top
   there are no rows. Disable it in Settings while the note is open: all rows
   disappear; re-enable and the current ancestors return.
2. Scroll into **Formatting section**: the previous child headings disappear.
   Add a new level-1 heading and a Setext heading (`Title` followed by `=====`)
   with paragraphs: each starts a new root section. Heading-looking text in a
   fence, YAML, list or quote never adds sticky rows.
3. Click a pinned heading, then use precise-jump Back: the heading is revealed
   below the chrome, the editor has focus, and Back restores the prior place.
   Tab to a heading button and press Enter: the same jump works.
4. Change `vscodian.markdown.stickyScroll.maxLines` to 2 while deeply scrolled:
   only the nearest two ancestors remain. Resize the editor to a short pane:
   the chrome takes at most one third of its height. Toggle Source mode:
   the same headings remain pinned; return to Live Preview.
5. Rename/remove a heading, undo, fold/unfold sections, and apply an external
   edit: labels and section ranges refresh without changing note text or undo.
   Open the same note in two groups and scroll to different sections: each
   panel shows its own ancestors.
6. Check light, dark and high-contrast themes, readable line width, line
   numbers on/off, right-to-left text and an open Find panel: rows stay legible,
   fit the viewport and remain below Find. Long labels truncate to one row.
   Wheel/trackpad input over the pinned rows still scrolls the note.
7. Disable sticky scroll while scrolled: all rows disappear immediately. Enable
   it again: the current ancestors return. The `minimal` preset has no rows.

### scrollAxisLock

On by default; needs a trackpad (or a Magic Mouse). Use a note with a table wider
than the pane (a dozen columns) between a few screens of text. A real
trackpad's momentum and event rate are what the automated checks cannot give.

1. With `editor.scrollPredominantAxis` at its default (on), swipe down over the
   table with a slight sideways wobble: the note scrolls and the table never
   moves sideways, however many swipes. Swipe along the table, again with a
   wobble: the table scrolls and the note does not move.
2. Swipe clearly diagonally (about 45 degrees) in the note and over the
   table: it pans as it did before this plugin (the browser gives a gesture to
   the first scroller that can take it, so over the table the table takes it).
   A swipe within about 27 degrees of an axis is locked to it; beyond that it
   is free.
3. Flick down and let the momentum coast: it stays vertical to the end. Pinch
   and Ctrl or Cmd with the wheel are left to the browser as before, and a
   mouse wheel scrolls as before.
4. Turn `editor.scrollPredominantAxis` off while the note is open: the wobble
   moves the table again. Turn it back on, and disable
   `vscodian.markdown.plugins.scrollAxisLock.enabled`: the same.
5. Do the same over the pinned heading rows, a code block, a Mermaid diagram
   and a display formula that are wider than the pane, and in a PDF zoomed in
   (see the PDF manual checks): each scrolls along the swipe's axis only.

### gitGutter

On by default. Needs the built-in Git extension and a note in a repository.

1. Commit `Core.md`, then edit a paragraph, add a line and delete a line: green
   (added), blue (modified) bars and a red triangle (deleted) appear between the
   line numbers and the fold markers within a moment, in the theme's
   `editorGutter.*Background` colours, in a light and a dark theme.
2. Change a table cell or a code block line: the rendered block gets one bar for
   the whole block.
3. Click a bar: a peek opens below the change with the HEAD and working-tree
   versions rendered side by side, changed words tinted. ↑/↓ move between
   changes, **Revert** restores the old text as one undo step, **Stage File**
   stages the file, Escape or ✕ closes it.
4. **Go to Next/Previous Git Change** (Alt+F5 / Shift+Alt+F5) wrap around; **Show
   Git Change** (Alt+F3) opens the peek.
5. Commit: the bars clear. Set `vscodian.markdown.gitGutter.compareTo` to
   `index`: bars compare with the staged text. Turn the plugin off: bars and
   peek disappear and nothing else changes.

### gitInline

Off by default; needs **gitGutter**. Turn it on with **Toggle Inline Git Changes**.

1. In the committed `Core.md` with edits (see gitGutter), run **Toggle Inline
   Git Changes**: removed words appear struck through in the
   `diffEditor.removedTextBackground` tint, added words in
   `diffEditor.insertedTextBackground`, added lines tinted, in a light and a
   dark theme. The caret skips the removed words; copying a passage does not
   include them.
2. A changed table, code block or frontmatter shows its HEAD version above it,
   rendered and dimmed, labelled "Before · line N in HEAD"; a removed paragraph
   shows struck through with "Removed". **Restore** puts the old text back as
   one undo step. With two changes in one table there is still one "Before",
   the committed table, and its **Restore** undoes both. With the caret at the
   top and the table scrolled into view, **Restore** does not jump to the caret.
3. Turn gitGutter off: inline changes disappear and the plugin waits ("Waiting
   for Git change bars"); on again, they return. Run the toggle again: every
   decoration goes and the note is unchanged.

### folding

`Core.md`.

1. Use the gutter, **Fold All**, **Unfold All** and **Toggle Fold**.
   Heading folds stop at the next heading of the same level; list folds
   include children. Reload: folds are restored.
2. `vscodian.markdown.folding.heading` and `vscodian.markdown.folding.indent`
   act independently.
3. Fold a heading, close the note and open it again: the heading is still
   folded. With the note folded in one group, open it in a second group:
   the same headings are folded there. Unfold one in the second group, type
   in the first, then close the first: reopened, the note shows the second
   group's folds (the last panel folded in).

### lineNumbers

On by default.

1. Open `Formatting.md` in VSCodian and, beside it, with **Open With >
   Text Editor**, in a light and a dark theme: the numbers use the same font
   family, the note's own size (`vscodian.markdown.editor.fontSize`), colours (brighter on the caret line), right alignment and gutter
   width, with fold chevrons between numbers and text on hover. Each number
   sits level with its line, including headings.
2. A rendered block (table, callout, math, diagram) lists the numbers of all
   the source lines it covers; no number is skipped. Inserting and deleting
   lines renumbers.
3. Set `editor.lineNumbers` (or `[markdown]` `editor.lineNumbers`) to `off`,
   `relative` and `interval`: the gutter follows without reopening.

### indentGuides

1. Nested lists in `Core.md` show one guide per ancestor list, aligned beneath
   its marker. In a scratch copy, add an ordered parent with three-space child
   indentation, tab-indented lists and task children: they use the same visual
   nesting steps. Long items keep
   guides through soft wraps without a second set at source tab stops. Hang
   list-prose continuations keep ancestor nesting guides only; deeper space-step
   continuations add Obsidian nobullet `cm-indent` columns. Indented code and
   non-list text retain source-column guides.
2. Toggle `vscodian.markdown.plugins.indentGuides.enabled` off: every guide
   disappears while bullets and indentation stay in place. Turn it on and
   switch to Source mode: guides follow source tab stops. Switch back: list
   guides follow visual nesting again, with no text edits.

### spellcheck

1. Misspelled words are underlined (the dictionary is the OS's); off
   removes underlines.

### autoPair

1. Brackets, quotes and Markdown markers (`**`, `==`, `` ` ``) pair and wrap
   selections; Backspace removes an empty pair.
   `vscodian.markdown.autoPair.brackets` and
   `vscodian.markdown.autoPair.markdown` switch the two families.

### smartLists

1. Enter continues a list item (bullets, numbers, tasks); Enter on an empty
   item ends the list; Backspace at an item start removes one character.

### formatting

`Core.md` (Formatting section).

1. Run **Toggle Bold**, **Toggle Italics**, **Toggle Strikethrough**,
   **Toggle Highlight**, **Toggle Inline Code** and **Toggle Comment** on a
   selection and at a caret, twice each. **Insert Link**, **Insert
   Horizontal Rule**, **Set Heading 0**–**6**, **Toggle Bullet List**,
   **Toggle Numbered List**, **Toggle Blockquote**, **Swap Line Up** and
   **Swap Line Down** act on all selected lines.
2. Mod+B, Mod+I and Mod+K are bound; the others are unbound until checked
   against Obsidian's hotkeys.
3. With a note as the active editor, focus the Explorer and press Mod+B:
   the sidebar toggles and the note is unchanged. From the Explorer, Mod+K
   Mod+S opens Keyboard Shortcuts; in Cursor, Mod+I and Mod+K from the chat
   input do what Cursor binds them to. Click back into the note: Mod+B, Mod+I
   and Mod+K format again, also inside a table cell. Repeat with the note
   open in two panels, focusing each in turn.

### vim

Off by default.

1. Normal, insert and visual modes; `:w`, `:q`, `:wq`, `:x`, `:u`, `:red`
   use VS Code's save, close and undo. IME in normal mode inserts nothing.
2. With Vim on, Control+O, B, I, K and Alt+0–6 reach
   Vim instead of VS Code; with Vim off they do not. With focus outside the
   note (Explorer, terminal, chat) they reach VS Code even with Vim on.
3. In a plain paragraph in `Formatting.md`, compare with the built-in editor
   using a Vim extension. Escape and `v` show a full block over one character,
   with the glyph readable in `editorCursor.background` on
   `editorCursor.foreground`. `i` shows a line; `R` and pending `r` show a
   two-pixel underline. Type a replacement or cancel with Escape: the block
   returns. Repeat with `3r`, visual-line/block selections, emoji, combining
   characters, a blank line, line end, headings and an active table cell.
4. Set native `editor.cursorWidth` to 3, then 5: insert-mode line width follows.
   Cycle `editor.cursorBlinking` through blink, smooth, phase, expand and solid:
   verify hard blinking, fading, soft blinking, vertical expansion and no blink.
   Set `editor.cursorSmoothCaretAnimation` to off, explicit and on: movement is
   immediate, animated for navigation, then animated for typing too. Verify in
   light and dark themes, after scrolling, when focus leaves, and in two panels.
5. With Vim off, cycle native `editor.cursorStyle` through line, block,
   underline, line-thin, block-outline and underline-thin. Line follows the
   native width, thin styles stay 1 px, underline is 2 px and blocks are one
   character wide. Check `[markdown]` overrides, live settings changes, selection
   backgrounds, and turning Vim off/on without changing the note or selection.

6. On macOS, use English and Chinese input sources in a disposable note. In normal
   mode, Shift+4 moves to the last character of the logical line, Shift+6 to its
   first nonblank character, and `0` to its start. Repeat in a narrow, wrapped CJK
   paragraph and in a table cell; cell motions stay inside that cell. Add leading
   spaces while editing the cell to distinguish `^` from `0`. Chinese `￥`/`¥`,
   `……`/`…`, or `Process` key events on Shift+4/6 must produce the same motions.
   In insert mode, punctuation remains literal; `f￥` and `r￥` retain their literal
   argument. Search/Ex prompts and an already active composition remain input.
   Repeat after disabling/re-enabling Vim and with the same note in two panels.

### pasteHtml

1. Copy a web page section with headings, emphasis, nested task lists,
   links, images and a table; paste: Markdown arrives as one undo step.
   Shift+Mod+V pastes plain text. Inside a table cell only that cell
   changes, unless what is pasted is a table or tab-separated text, which
   fills the cells from that one on. No pasted script runs.

### copyLinkForAgent

1. Select lines and run **Copy Link for Agents** (palette, editor
   context menu, selection menu): the clipboard holds `@path#start-end`
   (`#N` for one line), a blank line and the passage quoted with `> ` (or
   the only agent chat receives it), with a notice saying where it went.
   With more than 1,000 characters selected, the clipboard holds
   `@path#start-end` alone and the notice says "Link copied".
2. With unsaved changes, a prompt offers Save and Copy, Copy Text Only and
   Cancel; each does only that.
3. There is no Copy for Agent or Ask Agent about Selection command, title
   button, context menu item or Mod+Alt+C binding (removed or renamed by
   owner decision; Ctrl+C copies plain text).
4. On macOS, in VS Code and in Cursor, with only a caret in a paragraph,
   two-finger click (then Ctrl-click) a word: the word is selected and the
   first menu already lists Copy Link for Agents, which copies that word's
   line. Two-finger click inside an existing multi-line selection, on plain
   text and on a rendered link in it: the selection stays and the menu
   lists the item. On Windows or Linux, right-click with only a caret: the
   menu has no Copy Link for Agents.

### lookUp

Setup: `Core.md` and `Links.md` in the fixture vault, Live Preview, on macOS
in VS Code and in Cursor.

1. Two-finger click (then Ctrl-click) a word in a paragraph, a heading, bold
   text, a rendered link's label, a list item and a quote. The menu lists
   **Look Up** right after Copy Link for Agents; choosing it opens the
   Dictionary app at that word, without its punctuation ("word," looks up
   "word"), and the note is unchanged.
2. Select one word, two-finger click inside it: Look Up looks up that word.
   Select two words and two-finger click on one of them: it looks up the
   word under the pointer.
3. Two-finger click past the end of a short line or on a blank line:
   choosing Look Up does nothing.
4. With "Look up & data detectors" set to Force Click with one finger
   (System Settings › Trackpad), force-click a word in each place of step 1;
   then set it to Tap with three fingers and tap each. macOS shows the
   Dictionary popover for that word. If it does not, record the place, the
   editor (VS Code or Cursor) and its version: VSCodian cannot answer that
   gesture itself, only keep the word in the page's text
   (`test/browser/look-up.spec.ts` guards that).
5. Turn `vscodian.markdown.plugins.lookUp.enabled` off: the item leaves the
   menu. On Windows or Linux the menu never lists it.
6. On a Mac, in a Remote SSH window to a Linux machine (VSCodian runs in the
   extension host there, the note on the Mac), repeat step 1: Look Up is in
   the menu and opens the Dictionary app on the Mac at that word. Repeat
   in a dev container window if one is at hand.

### PDF link cards

1. With a note that links a passage of a PDF, open the PDF and rest the pointer
   on the highlight: a card shows the note's name and the text around the link,
   unsaved typing included. Click the entry: the note opens at the link.
2. Link the same passage from a second note and click the highlight: the card
   lists both.

### cursorBridge

In **Cursor** only: select text in Live Preview, press Cmd/Ctrl+L (Chat) and
Cmd/Ctrl+K (Edit). Edit should open Cursor’s native bar; Accept updates the note
in VSCodian without a custom apply-back. After a verified Edit, a left status-bar
item (`Return to VSCodian`) appears; click it (or run
`vscodian.markdown.cursorBridge.dismissEditMirror`) to abandon the mirror and
return to Live Preview. With no selection, both Chat and Edit no-op with a short
notice. Disable `vscodian.markdown.plugins.cursorBridge.enabled`
and confirm Cmd/Ctrl+K is Insert Link again. On plain VS Code, Insert Link keeps
Cmd/Ctrl+K. Leave `agentBridge` behaviour unchanged.


### openCopiedAgentReference

1. Copy `@Core.md#2-3` and run **Open Copied Agent Reference**, with no note
   open. Confirm the prefilled reference: VSCodian opens and
   selects those complete source lines. Repeat with a quoted reference and
   a one-line `#2` reference. A copied agent payload prefills only its first
   line; unrelated clipboard content leaves the prompt empty.
2. Repeat with CRLF, unsaved pending edits, and a note already open in two
   panels. The selected source range is computed after the target panel is
   ready and its edits are flushed. Out-of-range or malformed references
   show an error instead of selecting a different range.
3. Add a second disposable workspace folder containing `Core.md`. A
   relative reference asks which folder to use; cancel opens nothing.
   Full file/remote URIs select the explicit note without guessing a root.
   A missing file, `../` escape or escaping symlink is refused; no note is
   created. Canceling the reference prompt also opens nothing.
4. Native chat-link clicks remain host-controlled. Use this command when a
   click opens a note without revealing its line range; do not count it as
   transparent chat-click support or global Back/Forward history.

### sources and nested Properties

A note with `sources: https://example.com/paper` (a string) and a `generated`
map. Also open a note whose `sources` value is still a YAML list. Confirm light
and dark themes.

1. `sources` is a text property, the same control as `title` or any other
   string: a text field, type Text, no stacked rows, chips, source links, or
   disclosure. Edit the text and leave the field. The note stores a string.
   Undo restores the previous value. A list of 30 sources shows about 14
   lines, unclamped, and the wheel scrolls the rest without focusing it.
2. A YAML list under `sources` still opens as that same text field (the list's
   YAML text), not as cards or Unknown JSON. Committing the field stores a
   string. Replacing the list with one line of text keeps that string indented
   under `sources:` (a YAML plain scalar), not as a list.
3. `generated` (and any other nested map / list-of-maps) is editable as YAML in
   Properties and writes back into the note, still a map. `generated` and
   `verified` read like other text values: no border or code font, and no
   empty line under the last one. Scalar and scalar-list properties
   keep their usual controls.
4. Add a comment between `generated.by` and `generated.checksum`, and quote the
   checksum. Open the YAML draft: its comments and quoting match the source.
   Change only `by`, add another comment in the draft, and commit with
   Ctrl/Cmd+Enter or Save. Both comments and the checksum's quoting survive.
   Repeat with a CRLF note. Undo once restores the whole edit.
5. In source, add `first: &a 9007199254740993` and `mirror: *a`. Edit `first`
   through Properties. Inspect source: `mirror` becomes the exact decimal
   `9007199254740993`. Repeat with that number inside an anchored collection.
6. Add `pairs: !!pairs [a: 1, b: 2]` and an empty `!!pairs []`, plus nested
   `!!pairs`, `!!set`, `!!map` and `!!timestamp` values. These rows remain
   display-only. Editing another property leaves every tag unchanged.
7. Start a YAML draft, then edit its property or a frontmatter comment from
    another view before committing. The draft reports a conflict and preserves
    the other edit. A body-only edit still permits the property commit.

### vault graph

**Open Vault Graph** (`vscodian.markdown.graph.open`). One panel per window; running
the command again reveals it. The panel is not tied to a Markdown document.

1. With a note active, the toolbar shows its vault's name and path, and every
   note in the vault is drawn, `index.md` and `log.md` included. Notes are
   directed: a link from A to B is not the same edge as B to A. A note with no
   `type` is still drawn. Clicking a node opens that note.
2. With no note active and several vaults open, the command asks which vault
   to draw. Cancel leaves the previous scope. It does not pick the first
   workspace folder. Switching notes does not move the graph to the new note.
   **Choose Vault for Graph** (`vscodian.markdown.graph.chooseVault`) asks
   again.
3. Local mode draws the neighbourhood of the note that was active at open, or
   of the last node you clicked. Depth is 1–5, 1 by default. If filters hide that note, the
   panel says **Focus excluded by filters**. **Clear filters** brings it back
   and does not jump to a different note.
4. **Orphans** is on by default; turning it off hides notes with no links,
   as Obsidian's toggle does. The old "only orphans" mode is gone, so no
   setting of the toggle shows only orphans. Type, tag, folder and text
   search narrow the
   drawing. A vault over
   the node or edge cap shows the counts and draws nothing until the filters
   fit. There is no sampled substitute. **Re-layout** runs after a large change;
   filtering does not throw the remaining notes to new coordinates.
5. Hide the panel and show it again. The layout worker does not keep running
   while it is hidden. Close the panel. The worker stops. Repeat in light and
   dark themes. The graph does not request remote images or URLs.
6. Settings, all off in a minimal preset:    `vscodian.markdown.plugins.graph.enabled`,
   `vscodian.markdown.graph.maxNodes`, `vscodian.markdown.graph.maxEdges`,
   `vscodian.markdown.graph.defaultMode`, `vscodian.markdown.graph.localDepth`,
   `vscodian.markdown.graph.colorBy`.

### Local Graph pane

**Open Local Graph** (`vscodian.markdown.graph.openLocal`) reveals the Local
Graph pane in the VSCodian activity-bar container. It starts collapsed.

1. In a fresh window with no VSCodian editor open, run Open Local Graph: the
   pane shows, with **Open a note to see its local graph.** Open a note in the
   text editor: the pane draws that note's neighbourhood, the note larger and
   coloured. Its title bar's globe opens the Vault Graph panel.
2. Switch notes, tabs and groups: the pane follows the note in front, and a
   tab change that keeps the same note does not redraw. Focus a code file: the
   pane says to open a note; come back to a note and the Filters are as you
   left them. A Markdown file outside the workspace folders gets its own
   message.
3. On a note in a triangle A → B → C → A, compare with the README's table:
   depth 1 draws A, B, C with A → B and C → A; Neighbor links adds B → C;
   Incoming off leaves A and B; Outgoing off leaves A and C. Depth runs 1–5.
4. Tags, Attachments and Existing files only add and remove tag, attachment
   and unresolved nodes; Orphans off removes nodes left with no link; Search
   narrows by file name and keeps the focus. Clicking a note or attachment
   opens it and the pane follows it; tag and unresolved nodes do nothing.
5. Type prose in the focused note: the drawing does not move. Add a link to
   a note: the new note appears after a pause. Collapse the pane, switch
   notes and edit, then expand it: it draws the current note at once.
6. Reload the window with the pane expanded: it draws without opening a
   VSCodian editor first, and keeps its Filters and camera.

### PDF: where a link inside a PDF goes

1. Open a paper with linked citations. Rest the pointer on one: a card shows
   that place of the references page, with its page number; in a two-column
   paper, the reference's own column. Moving into the card keeps it; a key,
   scrolling, a press or moving away closes it. In a short window the card is
   smaller and still leaves the link clickable.
2. Do the same on a figure and a section reference, and with dark pages: the
   card is dark too.
3. Click the link: it goes there, and Back returns. A web link shows no card.

## External plugins

The sample plugin in `test/fixtures/sample-plugin/` is the example from
`API.md`. Its README says how to build it (`pnpm sample`), package it and
install it into the same isolated profile, and lists what it does.

1. In a note with `TODO` in it, each `TODO` gets a badge; clicking one
   shows which line it is on. Markers follow edits; deleting a line removes its
   marker. Two panels have independent marker sets.
2. Add `[#42](ticket:42)` to a note and click it: the issue page opens in
   the browser (`mwsampleTickets.baseUrl`). No "open external
   application?" prompt appears, because the plugin claims `ticket:`.
3. A ```` ```tickets ```` fence lists ticket links, rendered and sanitized.
   In an untrusted workspace it stays an ordinary code block.
4. **Sample Tickets: Refresh TODO Badges** recomputes the badges.
5. Turn it off in `vscodian.markdown.plugins.external` or uninstall it:
   markers, link handling, the fence renderer and the command go away
   without touching built-in plugins. **Show Plugin Status** lists it as
   external.

### gitDiffEditor

On by default; VS Code's text diff stays the default until
`vscodian.markdown.gitDiffEditor.diffEditor` is `rendered`.

1. With `Core.md` edited since the last commit, run **Open Rendered Git Diff**:
   a panel shows HEAD on the left (read-only badge) and the working tree on the
   right, both rendered, blocks side by side, changed words tinted with
   `diffEditor.removedTextBackground` / `insertedTextBackground`, added and
   removed blocks against a hatched spacer, in a light and a dark theme.
   Frontmatter, code and math show as lines with changed lines tinted.
2. Edit the note: the right side follows. **↑/↓** and Alt+F5 move between
   changes; **Open File** opens the note; **Text Diff** opens VS Code's diff.
3. Set `diffEditor` to `rendered` and open the note from Source Control
   (working tree and staged changes): the text diff tab is replaced by the
   rendered panel. Non-Markdown files keep the text diff.
4. Disable the plugin: open panels close and Source Control opens the text
   diff again.

5. Compare a note containing `# Intro`, a blank line, then
   `---\nstatus: retained\n---`, another blank line and `Tail.`. The body
   rule and setext heading stay visible when unchanged and when `retained`
   changes on one side. Actual leading frontmatter still shows as source lines.
6. Put `[g]: /target` before an unclosed fenced code block containing
   `keep exactly this`. An unchanged comparison shows only that original code;
   no reference definition appears inside the fence.
7. Compare `![diagram](assets/old.png)` with `![diagram](assets/new.png)` using
   different contained fixture images. Both load from their respective sides.
   Change the same image path between HEAD, index and working tree: each side
   shows its own bytes. Missing or escaped paths show explicit source fallbacks.
8. After Source Control takeover, close remaining native note editors. Stage
   new contents externally, then edit the working file externally. The open
   rendered panel follows both changes. Close the panel and repeat: no disposed
   panel updates or retained subscriptions should remain.

### templates

Use a disposable vault with `Templates/Meeting.md` containing
`# {{title}}`, `{{date}} {{time}}` and `{{date:DD.MM.YYYY}}`.

1. With `vscodian.markdown.templates.folder` empty, **Insert Template** says
   to set it. Set it to `Templates`: the picker lists `Meeting`; choosing it
   in `Notes/Plan.md` inserts `# Plan` and today's date and time at the
   caret, replacing a selection if there is one, with the caret after the
   text. Undo removes it.
2. In a vault whose `.obsidian/templates.json` sets `folder` and
   `dateFormat`, **Insert Template** uses those values until the matching
   VSCodian setting is set explicitly. A `dateFormat` such as
   `YYYY-MM-DD dddd` is not carried over. No `.obsidian` file changes.
3. A template written `# {{Title}}` and `{{DATE:YYYY}}` fills both in, as
   `{{title}}` and `{{date:YYYY}}` do.
4. With no templates folder set, **Insert Current Date** writes today's
   date (`YYYY-MM-DD`) at the caret and **Insert Current Time** the time
   (`HH:mm`), with the caret after it; with text selected, the date goes in
   at the selection's head (where the drag ended), and the selected text
   stays. With `templates.dateFormat` set to `DD.MM.YYYY`, the date follows
   it. Neither has a key.

### scratch and Marp

Use a disposable folder, never a personal vault.

1. **New Scratch Note** writes under `scratch/` (or
   `vscodian.markdown.scratch.folder`) with `title` and `captured` and no
   `type`.
2. A note with `marp: true` offers **Open Marp Preview to the Side**.
   **Export Marp Slide Deck** in an untrusted workspace is refused. With
   Marp for VS Code installed and the workspace trusted, the text editor
   opens and Marp's export follows. **Toggle Marp** flips only the `marp`
   flag. Set `vscodian.markdown.marp.open` to `textEditor`: the deck opens
   in the text editor; **Keep Marp Deck in VSCodian** brings it back.

<!-- command-setting-inventory:start -->
## Complete command and setting acceptance inventory

Use the disposable fixture vault from Setup. These rows enumerate every generated command, submenu and setting. No Obsidian observation is implied. All verify shortcuts remain unbound.

| Command | Default keys | Procedure and expected outcome |
| --- | --- | --- |
| `vscodian.markdown.copyLinkForAgent` — Copy Link for Agents | unbound | On a disposable fixture, run Copy Link for Agents; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.copyLinkForNotes` — Copy Link for Notes | unbound | Run Copy Link for Notes as in the editor scenarios above (scenario 10): quote, blank line and a link that reopens the note at those lines; clipboard only. |
| `vscodian.markdown.backlinks.sortByAlphabetical` — ✓ File name (A to Z) | unbound | On a disposable fixture, run ✓ File name (A to Z); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.sortByAlphabeticalReverse` — ✓ File name (Z to A) | unbound | On a disposable fixture, run ✓ File name (Z to A); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.sortByModifiedTime` — ✓ Modified time (new to old) | unbound | On a disposable fixture, run ✓ Modified time (new to old); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.sortByModifiedTimeReverse` — ✓ Modified time (old to new) | unbound | On a disposable fixture, run ✓ Modified time (old to new); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.enableExtraContext` — Show More Context | unbound | On a disposable fixture, run Show More Context; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.disableExtraContext` — ✓ Show More Context | unbound | On a disposable fixture, run ✓ Show More Context; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.enableOnlyThisPage` — Only This Page | unbound | On a disposable fixture, run Only This Page; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.backlinks.disableOnlyThisPage` — ✓ Only This Page | unbound | On a disposable fixture, run ✓ Only This Page; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertCallout` — Insert Callout | unbound | On a disposable fixture, run Insert Callout; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.changeCalloutType` — Change Callout Type… | unbound | With the caret in a callout, run it: the list opens with the current type ticked and selected; pick another, then Undo once. |
| `vscodian.markdown.editMenuCallout` — Edit Callout | unbound | Right-click a drawn callout and choose Edit Callout; its source is selected. Absent in a read-only note. |
| `vscodian.markdown.changeMenuCalloutType` — Change Callout Type… | unbound | Right-click a drawn callout, choose it and pick a type, None, and typed text that matches no type. |
| `vscodian.markdown.save` — Save | unbound | On a disposable fixture, run Save; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.undo` — Undo | unbound | On a disposable fixture, run Undo; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.redo` — Redo | unbound | On a disposable fixture, run Redo; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.close` — Close | unbound | On a disposable fixture, run Close; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.saveClose` — Save and Close | unbound | On a disposable fixture, run Save and Close; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.openAsText` — Open as Text | unbound | On a disposable fixture, run Open as Text; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.cursorBridge.chat` — Cursor Chat with Selection | ctrl+l (Mac cmd+l) | On a disposable fixture, run Cursor Chat with Selection; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.cursorBridge.edit` — Cursor Edit Selection | ctrl+k (Mac cmd+k) | On a disposable fixture, run Cursor Edit Selection; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.cursorBridge.dismissEditMirror` — Return to VSCodian | unbound | On a disposable fixture, run Return to VSCodian; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.jumpBack` — Go Back in Note | unbound | On a disposable fixture, run Go Back in Note; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.jumpForward` — Go Forward in Note | unbound | On a disposable fixture, run Go Forward in Note; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.titleActions` — Note Actions | unbound | On a disposable fixture, run Note Actions; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.selectionActions` — Selection Actions | unbound | On a disposable fixture, run Selection Actions; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.useForMarkdownInWorkspace` — Use VSCodian for Markdown in This Workspace | unbound | On a disposable fixture, run Use VSCodian for Markdown in This Workspace; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleTextEditor` — Toggle Text Editor | ctrl+e (Mac cmd+e); ctrl+e (Mac cmd+e) | On a disposable fixture, run Toggle Text Editor; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.goToLine` — Go to Line… | ctrl+g (Mac ctrl+g) | On a disposable fixture, run Go to Line…; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertEmbed` — Insert Embed | unbound | On a disposable fixture, run Insert Embed; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.foldAll` — Fold All | unbound | On a disposable fixture, run Fold All; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.unfoldAll` — Unfold All | unbound | On a disposable fixture, run Unfold All; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleFold` — Toggle Fold | unbound | On a disposable fixture, run Toggle Fold; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.foldMore` — Fold More | unbound | On a disposable fixture, run Fold More; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.foldLess` — Fold Less | unbound | On a disposable fixture, run Fold Less; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertFootnote` — Insert Footnote | unbound | On a disposable fixture, run Insert Footnote; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleBold` — Toggle Bold | ctrl+b (Mac cmd+b) | On a disposable fixture, run Toggle Bold; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleItalics` — Toggle Italics | ctrl+i (Mac cmd+i) | On a disposable fixture, run Toggle Italics; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleStrikethrough` — Toggle Strikethrough | unbound | On a disposable fixture, run Toggle Strikethrough; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlight` — Toggle Highlight | unbound | On a disposable fixture, run Toggle Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlightRed` — Toggle Red Highlight | unbound | On a disposable fixture, run Toggle Red Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlightOrange` — Toggle Orange Highlight | unbound | On a disposable fixture, run Toggle Orange Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlightYellow` — Toggle Yellow Highlight | unbound | On a disposable fixture, run Toggle Yellow Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlightGreen` — Toggle Green Highlight | unbound | On a disposable fixture, run Toggle Green Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlightBlue` — Toggle Blue Highlight | unbound | On a disposable fixture, run Toggle Blue Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleHighlightPurple` — Toggle Purple Highlight | unbound | On a disposable fixture, run Toggle Purple Highlight; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleCode` — Toggle Inline Code | unbound | On a disposable fixture, run Toggle Inline Code; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleComment` — Toggle Comment | ctrl+/ (Mac cmd+/) | On a disposable fixture, run Toggle Comment; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertLink` — Insert Link | ctrl+k (Mac cmd+k) | On a disposable fixture, run Insert Link; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertHorizontalRule` — Insert Horizontal Rule | unbound | On a disposable fixture, run Insert Horizontal Rule; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertCodeBlock` — Insert Code Block | unbound | On a disposable fixture, run Insert Code Block; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertTag` — Insert Tag | unbound | On a disposable fixture, run Insert Tag; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.clearFormatting` — Clear Formatting | unbound | On a disposable fixture, run Clear Formatting; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.deleteParagraph` — Delete Paragraph | unbound | On a disposable fixture, run Delete Paragraph; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.addCursorAbove` — Add Cursor Above | unbound | On a disposable fixture, run Add Cursor Above; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.addCursorBelow` — Add Cursor Below | unbound | On a disposable fixture, run Add Cursor Below; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleBulletList` — Toggle Bullet List | unbound | On a disposable fixture, run Toggle Bullet List; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleNumberedList` — Toggle Numbered List | unbound | On a disposable fixture, run Toggle Numbered List; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleBlockquote` — Toggle Blockquote | unbound | On a disposable fixture, run Toggle Blockquote; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.swapLineUp` — Swap Line Up | unbound | On a disposable fixture, run Swap Line Up; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.swapLineDown` — Swap Line Down | unbound | On a disposable fixture, run Swap Line Down; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading0` — Set Heading 0 | ctrl+alt+0 (Mac cmd+alt+0) | On a disposable fixture, run Set Heading 0; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading1` — Set Heading 1 | ctrl+alt+1 (Mac cmd+alt+1) | On a disposable fixture, run Set Heading 1; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading2` — Set Heading 2 | ctrl+alt+2 (Mac cmd+alt+2) | On a disposable fixture, run Set Heading 2; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading3` — Set Heading 3 | ctrl+alt+3 (Mac cmd+alt+3) | On a disposable fixture, run Set Heading 3; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading4` — Set Heading 4 | ctrl+alt+4 (Mac cmd+alt+4) | On a disposable fixture, run Set Heading 4; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading5` — Set Heading 5 | ctrl+alt+5 (Mac cmd+alt+5) | On a disposable fixture, run Set Heading 5; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setHeading6` — Set Heading 6 | ctrl+alt+6 (Mac cmd+alt+6) | On a disposable fixture, run Set Heading 6; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.gitDiffEditor.open` — Open Rendered Git Diff | unbound | On a disposable fixture, run Open Rendered Git Diff; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.gitGutter.nextChange` — Go to Next Git Change | alt+f5 | On a disposable fixture, run Go to Next Git Change; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.gitGutter.previousChange` — Go to Previous Git Change | shift+alt+f5 | On a disposable fixture, run Go to Previous Git Change; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.gitGutter.showChange` — Show Git Change | alt+f3 | On a disposable fixture, run Show Git Change; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.graph.open` — Open Vault Graph | unbound | On a disposable fixture, run Open Vault Graph; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.graph.chooseVault` — Choose Vault for Graph | unbound | On a disposable fixture, run Choose Vault for Graph; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.graph.openLocal` — Open Local Graph | unbound | On a disposable fixture, run Open Local Graph; confirm the Local Graph pane scenario above. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.ideContext.copy` — Copy IDE Context | unbound | On a disposable fixture, run Copy IDE Context; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.ideContext.send` — Send IDE Context to Agent… | unbound | On a disposable fixture, run Send IDE Context to Agent…; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.downloadAttachments` — Download Attachments for Current File | unbound | On a disposable fixture with `![A cat](https://…/cat.png)` twice, a web page link written as an image and a `data:` image: run the command and choose Download; confirm one `cat.png` (or `cat 1.png`) and one `Image.*` in the attachment folder, embeds that keep the alt text, the page link left as it was, and that one undo restores the note. Choosing nothing changes nothing. |
| `vscodian.markdown.renameHeading` — Rename Heading… | unbound | On a disposable fixture, run Rename Heading…; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertWikilink` — Insert Wikilink | unbound | On a disposable fixture, run Insert Wikilink; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.followLink` — Follow Link | alt+enter | On a disposable fixture, run Follow Link; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.openLinkInNewTab` — Open Link in New Tab | ctrl+enter (Mac cmd+enter) | On a disposable fixture, run Open Link in New Tab; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.openLinkToSide` — Open Link to Side | ctrl+alt+enter (Mac cmd+alt+enter) | On a disposable fixture, run Open Link to Side; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.followMenuLink` — Follow Link | unbound | Right-click a link and choose Follow Link; it opens that link, wherever the caret is. |
| `vscodian.markdown.openMenuLinkInNewTab` — Open Link in New Tab | unbound | Right-click a link and choose Open Link in New Tab. |
| `vscodian.markdown.openMenuLinkToSide` — Open Link to Side | unbound | Right-click a link and choose Open Link to Side. |
| `vscodian.markdown.createMenuLink` — Create This Note | unbound | Right-click a dimmed wikilink and choose Create This Note; the note is created and opened. |
| `vscodian.markdown.editLink` — Edit Link | unbound | With the caret in a link, run Edit Link; its target is selected. |
| `vscodian.markdown.copyLink` — Copy Link | unbound | With the caret in a link to a note, run Copy Link and paste: a new link to it. In a web link, its address. |
| `vscodian.markdown.editMenuLink` — Edit Link | unbound | Right-click a link in Live Preview and choose Edit Link; its source shows with the target selected. Absent in a read-only note and on a link in a callout or embedded note. |
| `vscodian.markdown.copyMenuLink` — Copy Link | unbound | Right-click a link to a note with nothing selected: no Cut, Copy, Paste, Format or Insert. Choose Copy Link and paste. |
| `vscodian.markdown.copyMenuUrl` — Copy URL | unbound | Right-click a web link, choose Copy URL and paste the address. |
| `vscodian.markdown.copyMenuLinkText` — Copy | unbound | Right-click a link in a drawn callout with nothing selected, choose Copy and paste: the text the link shows. |
| `vscodian.markdown.pasteAsPlainText` — Paste as Plain Text | unbound | Copy rich text, right-click the note and choose Paste as Plain Text beside Paste; no Markdown formatting is added. |
| `vscodian.markdown.toggleSourceMode` — Toggle Live Preview/Source Mode | unbound | On a disposable fixture, run Toggle Live Preview/Source Mode; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.lookUp` — Look Up | unbound | On macOS, right-click a word in a note and choose Look Up: the Dictionary app opens at that word (see the lookUp scenarios above). Hidden from the palette and absent from the menu off macOS. |
| `vscodian.markdown.marp.preview` — Open Marp Preview to the Side | unbound | On a disposable fixture, run Open Marp Preview to the Side; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.marp.export` — Export Marp Slide Deck | unbound | On a disposable fixture, run Export Marp Slide Deck; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.marp.toggle` — Toggle Marp | unbound | On a disposable fixture, run Toggle Marp; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.marp.keepInWorkshop` — Keep Marp Deck in VSCodian | unbound | On a disposable fixture, run Keep Marp Deck in VSCodian; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleInlineMath` — Toggle Inline Math | unbound | On a disposable fixture, run Toggle Inline Math; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertMathBlock` — Insert Math Block | unbound | On a disposable fixture, run Insert Math Block; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.sortByDocument` — ✓ Order in the note | unbound | On a disposable fixture, run ✓ Order in the note; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.sortByAlphabetical` — ✓ File name (A to Z) | unbound | On a disposable fixture, run ✓ File name (A to Z); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.sortByAlphabeticalReverse` — ✓ File name (Z to A) | unbound | On a disposable fixture, run ✓ File name (Z to A); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.sortByModifiedTime` — ✓ Modified time (new to old) | unbound | On a disposable fixture, run ✓ Modified time (new to old); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.sortByModifiedTimeReverse` — ✓ Modified time (old to new) | unbound | On a disposable fixture, run ✓ Modified time (old to new); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.enableExtraContext` — Show More Context | unbound | On a disposable fixture, run Show More Context; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outgoingLinks.disableExtraContext` — ✓ Show More Context | unbound | On a disposable fixture, run ✓ Show More Context; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outline.expandAll` — Expand All | unbound | On a disposable fixture, run Expand All; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outline.enableFollowCursor` — Follow Cursor | unbound | On a disposable fixture, run Follow Cursor; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outline.disableFollowCursor` — ✓ Follow Cursor | unbound | On a disposable fixture, run ✓ Follow Cursor; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outline.toggle` — Toggle Markdown Outline | ctrl+alt+o (Mac ctrl+cmd+o) | On a disposable fixture, run Toggle Markdown Outline; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.outline.goToHeading` — Go to Heading… | ctrl+shift+o (Mac cmd+shift+o) | On a disposable fixture, run Go to Heading…; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.previewLink` — Preview Link at Caret | unbound | With the caret in an internal link, run Preview Link at Caret: the page preview opens with the focus in it (pagePreview step 2); on plain text nothing opens. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.addProperty` — Add File Property | ctrl+; (Mac cmd+;) | On a disposable fixture, run Add File Property; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.addAlias` — Add Alias | unbound | On a disposable fixture, run Add Alias; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.clearProperties` — Clear File Properties | unbound | On a disposable fixture, run Clear File Properties; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleFoldProperties` — Toggle Fold Properties | unbound | On a disposable fixture, run Toggle Fold Properties; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.managePlugins` — Manage Plugins | unbound | On a disposable fixture, run Manage Plugins; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.openCopiedAgentReference` — Open Copied Agent Reference | unbound | On a disposable fixture, run Open Copied Agent Reference; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.showPluginStatus` — Show Plugin Status | unbound | On a disposable fixture, run Show Plugin Status; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.quickSwitcher` — Quick Switcher | unbound | On a disposable fixture, run Quick Switcher; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.quickSwitcher.openInNewTab` — Quick Switcher: Open in New Tab | ctrl+enter (Mac cmd+enter), only in the open quick switcher | Hidden from the palette. In the quick switcher, press the key on a row; confirm it opens or creates as quickSwitcher step 4 says. |
| `vscodian.markdown.quickSwitcher.openToSide` — Quick Switcher: Open to the Side | ctrl+alt+enter (Mac cmd+alt+enter), only in the open quick switcher | Hidden from the palette. In the quick switcher, press the key on a row; confirm it opens or creates as quickSwitcher step 4 says. |
| `vscodian.markdown.quickSwitcher.create` — Quick Switcher: Create Note | shift+enter, only in the open quick switcher | Hidden from the palette. In the quick switcher, press the key on a row; confirm it opens or creates as quickSwitcher step 4 says. |
| `vscodian.markdown.quickSwitcher.createInNewTab` — Quick Switcher: Create Note in New Tab | ctrl+shift+enter (Mac cmd+shift+enter), only in the open quick switcher | Hidden from the palette. In the quick switcher, press the key on a row; confirm it opens or creates as quickSwitcher step 4 says. |
| `vscodian.markdown.scratch.new` — New Scratch Note | unbound | On a disposable fixture, run New Scratch Note; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.templates.insert` — Insert Template | unbound | On a disposable fixture, run Insert Template; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.templates.insertCurrentDate` — Insert Current Date | unbound | On a disposable fixture, run Insert Current Date; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.templates.insertCurrentTime` — Insert Current Time | unbound | On a disposable fixture, run Insert Current Time; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.openSettings` — Open Settings | unbound | On a disposable fixture, run Open Settings; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.changeSetting` — Change Setting… | unbound | On a disposable fixture, run Change Setting…; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.setNoteFontSize` — Set Note Font Size | unbound | On a disposable fixture, run Set Note Font Size; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.increaseFontSize` — Increase Font Size | unbound | On a disposable fixture, run Increase Font Size; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.decreaseFontSize` — Decrease Font Size | unbound | On a disposable fixture, run Decrease Font Size; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleLineNumbers` — Toggle Line Numbers | unbound | On a disposable fixture, run Toggle Line Numbers; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleReadableLineWidth` — Toggle Readable Line Width | unbound | On a disposable fixture, run Toggle Readable Line Width; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleMermaid` — Toggle Mermaid Diagrams | unbound | On a disposable fixture, run Toggle Mermaid Diagrams; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleInlineTitle` — Toggle Inline Title | unbound | On a disposable fixture, run Toggle Inline Title; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleInlineGitChanges` — Toggle Inline Git Changes | unbound | On a disposable fixture, run Toggle Inline Git Changes; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleVim` — Toggle Vim Mode | unbound | On a disposable fixture, run Toggle Vim Mode; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.statusMenu` — Quick Settings… | unbound | With a note active, click the status bar gear (or run Quick Settings…): the switches show their state; pick one and its setting flips; Change Setting…, Manage Plugins and Open Settings run those commands. The status bar also shows the note's mode (a click switches it) and a Vim switch. |
| `vscodian.markdown.toggleSpellcheck` — Toggle Spellcheck | unbound | On a disposable fixture, run Toggle Spellcheck; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.insertTable` — Insert Table | unbound | On a disposable fixture, run Insert Table; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableInsertRowAbove` — Table: Insert Row Above | unbound | On a disposable fixture, run Table: Insert Row Above; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableInsertRowBelow` — Table: Insert Row Below | unbound | On a disposable fixture, run Table: Insert Row Below; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableInsertColumnLeft` — Table: Insert Column Left | unbound | On a disposable fixture, run Table: Insert Column Left; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableInsertColumnRight` — Table: Insert Column Right | unbound | On a disposable fixture, run Table: Insert Column Right; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableDeleteRow` — Table: Delete Row | unbound | On a disposable fixture, run Table: Delete Row; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableDeleteColumn` — Table: Delete Column | unbound | On a disposable fixture, run Table: Delete Column; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableDuplicateRow` — Table: Duplicate Row | unbound | On a disposable fixture, run Table: Duplicate Row; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableDuplicateColumn` — Table: Duplicate Column | unbound | On a disposable fixture, run Table: Duplicate Column; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableMoveRowUp` — Table: Move Row Up | unbound | On a disposable fixture, run Table: Move Row Up; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableMoveRowDown` — Table: Move Row Down | unbound | On a disposable fixture, run Table: Move Row Down; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableMoveColumnLeft` — Table: Move Column Left | unbound | On a disposable fixture, run Table: Move Column Left; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableMoveColumnRight` — Table: Move Column Right | unbound | On a disposable fixture, run Table: Move Column Right; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableAlignLeft` — Table: Align Left | unbound | On a disposable fixture, run Table: Align Left; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableAlignCenter` — Table: Align Center | unbound | On a disposable fixture, run Table: Align Center; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableAlignRight` — Table: Align Right | unbound | On a disposable fixture, run Table: Align Right; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableAlignDefault` — Table: Align Default | unbound | On a disposable fixture, run Table: Align Default; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableSortAscending` — Table: Sort Ascending | unbound | On a disposable fixture, run Table: Sort Ascending; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableSortDescending` — Table: Sort Descending | unbound | On a disposable fixture, run Table: Sort Descending; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tableDeleteTable` — Table: Delete Table | unbound | On a disposable fixture, run Table: Delete Table; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.find` — Find Tag… | unbound | On a disposable fixture, run Find Tag…; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.editTag` — Edit Tag | unbound | Right-click a tag in a note and choose Edit Tag; its name is selected (tags scenario 5). Hidden from the palette. |
| `vscodian.markdown.tags.rename` — Rename… | f2 | On a throwaway vault, run Rename… on a row of the Tags view (tags scenario 4). Hidden from the palette. |
| `vscodian.markdown.tags.moveTo` — Move to… | unbound | On a throwaway vault, run Move to… on a row of the Tags view (tags scenario 4). Hidden from the palette. |
| `vscodian.markdown.tags.sortByFrequency` — ✓ Frequency (most used first) | unbound | On a disposable fixture, run ✓ Frequency (most used first); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.sortByFrequencyReverse` — ✓ Frequency (least used first) | unbound | On a disposable fixture, run ✓ Frequency (least used first); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.sortByName` — ✓ Name (A to Z) | unbound | On a disposable fixture, run ✓ Name (A to Z); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.sortByNameReverse` — ✓ Name (Z to A) | unbound | On a disposable fixture, run ✓ Name (Z to A); confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.enableNested` — Show Nested Tags | unbound | On a disposable fixture, run Show Nested Tags; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.tags.disableNested` — ✓ Show Nested Tags | unbound | On a disposable fixture, run ✓ Show Nested Tags; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.toggleChecklist` — Toggle Checklist Status | ctrl+l (Mac cmd+l); not in Cursor | On a disposable fixture, run Toggle Checklist Status; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.cycleListChecklist` — Cycle List Checklist | unbound | On a disposable fixture, run Cycle List Checklist; confirm its named action using the plugin scenarios above, then undo where applicable. Repeat after disable/re-enable and switching panes. |
| `vscodian.markdown.consumeVimHostShortcut` — Consume Vim Host Shortcut | ctrl+o (Mac ctrl+o); ctrl+b (Mac ctrl+b); ctrl+i (Mac ctrl+i); ctrl+k (Mac ctrl+k) | Enable Vim and press the listed keys; host commands must not steal them. This helper stays hidden from the palette. |
| `vscodian.markdown.handleVimCtrlN` — Vim Ctrl+N | ctrl+n (Mac ctrl+n) | Enable Vim in Live Preview and press Ctrl+N; must not open Untitled and must move like j (<C-n>). Disable Vim: Ctrl+N opens Untitled. Hidden from the palette. |

| Submenu of the note's menu | Items | Procedure and expected outcome |
| --- | --- | --- |
| `vscodian.markdown.menu.format` — Format | Toggle Bold, Toggle Italics, Toggle Strikethrough, Toggle Highlight, Toggle Inline Code | Right-click the note's text and open Format: it lists its items beside its row, by click or Right, and each runs as from the palette, with the commands' titles. |
| `vscodian.markdown.menu.highlight` — Highlight | Toggle Red Highlight, Toggle Orange Highlight, Toggle Yellow Highlight, Toggle Green Highlight, Toggle Blue Highlight, Toggle Purple Highlight | Right-click the note's text and open Highlight: it lists its items beside its row, by click or Right, and each runs as from the palette, with the commands' titles. |
| `vscodian.markdown.menu.insert` — Insert | Insert Link | Right-click the note's text and open Insert: it lists its items beside its row, by click or Right, and each runs as from the palette, with the commands' titles. |

| Setting | Default | Procedure |
| --- | --- | --- |
| `vscodian.markdown.plugins.agentBridge.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.attachments.enabled` | `true` | boolean; drop/paste an image into a note, confirm a timestamp file under `files.attachmentFolder` and its embed; turn off and confirm drop/paste leave the vault unchanged; then reset. |
| `vscodian.markdown.plugins.autoPair.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.backlinks.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.callouts.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.codeBlocks.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.cursorBridge.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.diagrams.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.embeds.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.folding.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.footnotes.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.formatting.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.gitBlame.enabled` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.gitDiffEditor.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.gitGutter.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.gitInline.enabled` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.graph.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.ideContext.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.indentGuides.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.inlineTitle.enabled` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.lineNumbers.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.linkUpdates.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.links.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.lookUp.enabled` | `true` | boolean; turn off on macOS and confirm Look Up leaves the note's right-click menu; then reset. |
| `vscodian.markdown.plugins.marp.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.math.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.obsidianCompat.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.onlineVideos.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.outgoingLinks.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.outline.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.projects.enabled` | `true` | Open a vault with `resources/moc.md` and `projects/demo/overview.md`. In Projects, open both files. Add `projects/demo/moc.md` and check that Map appears. Add `projects/demo/notes/detail.md` and check that it stays out of the tree. Disable Projects, verify that the view disappears, then reset the setting. |
| `vscodian.markdown.plugins.pagePreview.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.pagePreview.hoverWithoutModifier` | `false` | Enable and hover a note link without Mod. Disable and repeat. Only Mod-hover should open it again. |
| `vscodian.markdown.plugins.pasteHtml.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.properties.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.quickSwitcher.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.scratch.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.scrollAxisLock.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.search.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.smartLists.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.spellcheck.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.stickyScroll.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.suggest.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.tables.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.tags.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.tasks.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.vim.enabled` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.wordCount.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.autoPair.brackets` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.autoPair.markdown` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.backlinks.sortOrder` | `"alphabetical"` | alphabetical / alphabeticalReverse / byModifiedTime / byModifiedTimeReverse; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.backlinks.extraContext` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.backlinks.onlyThisPage` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.diagrams.zoom` | `100` | number (25-400); with a note open, set it to 150 and confirm diagrams that were not zoomed go to 150 % at once (images stay at 100 %) and a diagram zoomed with its buttons keeps its zoom; set 1000 by hand and confirm 400 %, `abc` and confirm 100 %; then reset the override. |
| `vscodian.markdown.editor.defaultMode` | `"livePreview"` | livePreview / source; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.readableLineLength` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.reclaimTextEditor` | `"auto"` | auto / on / off; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.reclaimInPlaceTextEditor` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.warmTextDocument` | `"auto"` | auto / on / off; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.firstPaintSnapshot` | `true` | boolean; open a note with it on, then off, in a real window: the first screen (headings, paragraphs, lists, quotes, code) shows before the editor loads and does not move when the editor replaces it; reset the override. |
| `vscodian.markdown.editor.strictLineBreaks` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.rightToLeft` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.dragScrollSpeed` | `4` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.autosave` | `true` | boolean; in VS Code with `files.autoSave` off, type in a note open in VSCodian and stop: about 2 s later the tab's unsaved dot clears without Save, and typing on keeps pushing the save back. With the setting off the dot stays until Save. With `files.autoSave` set to `afterDelay` VS Code saves instead (the setting changes nothing). An untitled note stays unsaved. Change the file on disk under unsaved edits: VS Code's save conflict shows once and does not come back until the next edit. Reset the override. |
| `vscodian.markdown.editor.useTabs` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.tabSize` | `4` | integer; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.fontSize` | `16` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.editor.lineHeight` | `1.5` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.folding.heading` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.folding.indent` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.gitDiffEditor.diffEditor` | `"native"` | native / rendered; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.gitGutter.compareTo` | `"HEAD"` | HEAD / index; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.graph.maxNodes` | `20000` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.graph.maxEdges` | `100000` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.graph.defaultMode` | `"global"` | global / local; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.graph.localDepth` | `1` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.graph.colorBy` | `"type"` | type / folder / tag; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.linkUpdates.mode` | `"prompt"` | prompt / always / never; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.links.newLinkFormat` | `"shortest"` | shortest / relative / absolute; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.links.useWikilinks` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.links.folderNote` | `"index.md"` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.links.focusNewTab` | `true` | boolean; change at workspace-folder scope, run Open Link in New Tab and Open Link to Side on a link, and confirm the caret stays in the source note when off and moves to the new tab when on; then reset the override. |
| `vscodian.markdown.files.newNoteFolder` | `""` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.files.newNoteTemplate` | `""` | string; set it to a note of the disposable vault holding `{{date}}`, follow a link to a missing note and confirm its text; point it at a missing file, confirm the warning and its button, then reset. |
| `vscodian.markdown.files.attachmentFolder` | `""` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.attachments.deleteUnlinkedAttachments` | `"ask"` | ask / always / never; in a disposable vault where `A.md` alone embeds `only-a.png` and `A.md` and `B.md` both embed `shared.png`, delete `A.md` in the Explorer: `ask` offers only `only-a.png` after the note is gone (Delete, Always Delete, Never Delete; Cancel keeps it), `always` moves it to the trash without asking, `never` offers nothing; `shared.png` is never offered while `B.md` stays; then reset the override. |
| `vscodian.markdown.marp.open` | `"workbench"` | workbench / textEditor; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.math.macros` | `{}` | object; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.obsidianCompat.configFolder` | `".obsidian"` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.outgoingLinks.sortOrder` | `"document"` | document / alphabetical / alphabeticalReverse / byModifiedTime / byModifiedTimeReverse; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.outgoingLinks.extraContext` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.outline.followCursor` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.outline.expandMode` | `"accordion"` | accordion / all; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.properties.display` | `"visible"` | visible / hidden / source; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.properties.listPreviewCount` | `0` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.properties.dateFormat` | `default` | one of eight formats; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.properties.firstDayOfWeek` | `default` | a weekday; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.properties.use24HourTime` | `default` | `on` or `off`; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.scratch.folder` | `"scratch"` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.templates.enabled` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.templates.folder` | `""` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.templates.dateFormat` | `"YYYY-MM-DD"` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.templates.timeFormat` | `"HH:mm"` | string; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.stickyScroll.maxLines` | `5` | number; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.tags.viewSort` | `"frequency"` | frequency / frequencyReverse / name / nameReverse; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.tags.viewNested` | `true` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.vault.rootMarkers` | `[".obsidian"]` | array; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.vault.excludedFiles` | `[]` | array; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.vault.showUnsupportedFiles` | `false` | boolean; in a vault with a `.csv` or `.zip` file, confirm the Quick Switcher finds it only when on; then reset the override. |
| `vscodian.markdown.vim.caretStyle` | `"obsidian"` | obsidian / vscodevim / codemirror; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.copyLinkForAgent.target` | `"auto"` | auto / cursor / chat / claudeCode / codex / clipboard; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.debug.logging` | `false` | boolean; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.plugins.external` | `{}` | object; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |
| `vscodian.markdown.preset` | `"obsidian"` | obsidian / minimal; change at workspace-folder scope, verify the owning plugin scenario, then reset the override. |

Attachment folder (`files.attachmentFolder`) is where dropped, pasted, and HTML-paste images are saved under timestamp names. `links.useWikilinks` changes suggestion acceptance; explicit Insert Wikilink retains wiki syntax. Strict line breaks affects rendered Markdown; source text and its line boundaries remain intact. Default mode affects newly opened panes, not restored pane state.
<!-- command-setting-inventory:end -->


## Quotes from a PDF into a note

1. Disposable vault with a PDF and two notes. Click in note A at the end of a
   line, then go to the PDF, select text and press Ctrl+Alt+Enter: A shows,
   the quote and its link are a paragraph of their own after that line, and
   typing goes under them. Undo twice: the typing, then the whole quote.
2. Repeat with A in VSCodian and in the text editor, visible beside the PDF
   and hidden behind it, and with the cursor on an empty line.
3. Close A (leave B open), add again: B is unchanged, a message says the
   quote was copied, and pasting gives it.
4. Right-click selected text: **Copy Link for Notes in Color** has Yellow, Red,
   Note, Important and Other Color…; set `vscodian.pdf.noteLinkFormat` to
   `callout` and `link` and paste each into Obsidian with PDF++: the link is in
   the note's links and the passage is highlighted.
5. With regions on, Alt-drag a figure and copy: pasted, it is the figure.
   Select Chinese text across lines: the quote has no spaces at the wraps.
6. With the cursor in a table row, then in a fenced code block, add a quote: it
   goes after the whole table or block. With A open in two groups, or only in
   a diff (Open Changes), it goes into the one you used last.
7. Highlight text across a word hyphenated at a line end, right-click the mark
   and copy: the word is whole.

## Local precise-jump navigation and restore races

`vscodian.markdown.jumpBack` (**Go Back in Note**) and
`vscodian.markdown.jumpForward` (**Go Forward in Note**) are unbound commands
and editor-title buttons. Exercise them in the scenarios below; native cross-file
history and Vim Control+O/Control+I remain separate.

- Jump between headings, block links, footnotes, explicit find matches and copied
  agent references. Back restores the departure selection and reading position;
  Forward restores the later view. Scroll before Back, then Forward, and confirm
  that departure scroll was refreshed. Typing and scrolling alone add no entries.
- Back, then a new link jump: the old forward branch disappears. Verify repeated
  identical jumps, 100-entry eviction, Unicode/CRLF notes and source edits before
  saved targets. Typing immediately after a jump must not lose that jump.
- Open the same note twice. Histories and positions remain independent. Recreate
  one webview without closing its pane: its stack remains. Closing/reopening the
  pane or restarting the extension host clears it. No cross-file stack is claimed.
- Delay initialization/layout; issue a newer reveal, switch panes or close the
  target. The old request must not move/focus a replacement webview. Check normal
  and side opens with both cold and warm same-note panes, including vertical splits.
- Navigate successfully, recreate the webview, and verify no stale URI target
  replays. Missing heading/block links show a message and preserve the caret.
- Restore a note with delayed image/font/math layout after a settled scroll.
  The source-line anchor stays at its viewport offset. Wheel, pointer and key
  interaction cancel pinning. Check folded tables/callouts and wrapped headings.
- Preserve standard Vim Ctrl+O/Ctrl+I and Cmd+I italics. Test text Undo separately:
  navigation history is not the native text history stack.

Native/browser suites were not expanded for these cases. These are pending
computer-use acceptance steps, not evidence of passed native behavior.

## Obsidian compatibility

Setup: copy `test/fixtures/vault` to two disposable workspace folders. Keep both
`.obsidian` files; add `.git` as another root marker in one folder. Never use the
owner's vault for these checks.

1. In one vault's `app.json`, set Markdown links, relative link format, attachment
   folder `/`, new-file location `current`, an `Archive/` ignore filter, hidden
   properties, `livePreview: false` and `alwaysUpdateLinks: true`. Open a fresh
   VSCodian editor. It starts in Source mode; a fresh Live Preview view hides
   properties; link insertion uses Markdown/relative text, new notes use the
   originating folder, and archived notes leave switcher/search results but
   remain linkable. Rename a referenced note: links update without a prompt.
2. Set each corresponding VSCodian setting explicitly in user, workspace,
   folder and applicable Markdown language settings. That explicit value wins,
   even when it equals the package default. Remove it to restore vault policy.
   Confirm VS Code settings files never change when `app.json` changes.
3. Give the second vault different app policies; open both and split one note
   into two panels. Each panel and command uses its originating vault. Switching
   focus during a new-note or rename action must not select another vault's
   policy. `alwaysUpdateLinks: false` maps to MW's `prompt` mode.
4. Externally edit and delete `app.json`; effective settings refresh or return to
   package defaults. Temporarily write invalid JSON: the last good policies stay
   in use and the output channel logs the read failure once. Fix the JSON to
   resume updates. `editor.defaultMode` applies when opening a new view.
5. Set `obsidianCompat.configFolder` to `.obsidian-awesome` and create that
   folder's files. Its policies replace `.obsidian` immediately; changes to the
   previous profile no longer apply. `.git` never becomes the config folder by
   marker order. A path outside the vault or an escaping symlink is rejected
   without blocking the Markdown editor or writing a file.
6. Turn Obsidian Compatibility off, then on; policies disappear and return, and
   closing/reloading the extension leaves no duplicate watchers. Inspect the
   fixture `types.json`: aliases remains `aliases`, tags remains `tags`, and
   cssclasses remains `multitext`. The properties UI still uses its existing
   preference storage. The compatibility registry is read-only because the host
   has no atomic conditional-write API: service edits reject, leaving existing
   bytes and unknown entries untouched and missing files/directories absent.
   External changes still refresh the scoped snapshots. Service rejection and
   concurrent-writer behavior are unit tested, with no new browser/native suite
   or UI type-storage migration.

## Current-line authorship (`gitBlame`)

In a disposable Git repository, commit a Markdown note with several paragraphs.
Change paragraph 2 in a second commit with a different author. Open the note in
Live Preview with `vscodian.markdown.plugins.gitBlame.enabled` on.

1. Put the main caret on an unchanged committed line. Expect quiet EOL text
   `subject, author (relative time)` (VS Code default blame template), with “You” for matching Git identity. A
   root/boundary commit must still appear; long subjects end in an ellipsis.
   The ghost stays one visual line (no soft wrap, ellipsis if long) and is clearly dimmer than
   body or heading text, while remaining readable.
   Hover the EOL ghost: a tooltip shows author, relative and absolute time,
   the full subject, and the commit body (not only the truncated ghost).

2. Insert an unsaved line above paragraph 1, then put the caret on its shifted
   first line. Expect its original author/commit, rather than paragraph 2's
   author. On the newly inserted line, expect no ghost.
3. Edit without moving the caret, and move rapidly between lines. Expect the
   ghost to clear immediately and refresh after settling; old replies must not
   flash back. Same-line horizontal motion keeps the current ghost.
4. Open the same note in two panels. Move their carets independently, then
   commit/checkout in the disposable repository. Expect both to clear and
   refresh, with each showing its own caret line.
5. Toggle the setting off/on during rapid movement, and rename/reopen the note.
   Expect no old reply after disable or in another document. Re-enabling works
   immediately even after earlier repository changes.
6. Leave change bars and inline changes on: gutter clicks, peek, Revert and
   inline changes must still work. Turn the change bars off: authorship remains.
   Source mode hides authorship. Empty, untracked and non-repository notes show
   nothing. Check light, dark and high-contrast themes for readable muted text.
