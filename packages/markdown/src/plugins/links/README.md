# Links

Renders and follows wikilinks and Markdown links, with local heading/block
navigation and side opens, like Obsidian's internal links. Wikilinks to notes
that do not exist yet are dimmed with a dotted underline. Links to PDFs
(`[[paper.pdf#page=3]]`, `[text](paper.pdf#page=3&viewrect=…)`) open in PDF
VSCodian at that page and box, through its Open Location command. As in
Obsidian 1.15.0, Alt+Enter follows the link at the caret, Mod+Enter opens it
in a new tab and Mod+Alt+Enter to the side; Mod-click and a middle click open
a new tab, Mod+Alt-click the side. A PDF that is open already is shown in the
tab it has, unless the side is asked for.

## How it works

The webview decorates wikilinks, distinguishes source clicks from rendered clicks
and selection gestures, and routes commands through a shared opener. Local
fragments navigate with metadata; other requests cross a validated RPC channel.
The host authorizes embedded source identities, offers links to host plugins,
then applies scheme policy or resolves through the vault/native adapter.
Native opening binds a panel ID before waiting for the links plugin, which
registers each editor's reveal: every jump into a note (links, Outline rows,
Go to Heading, Backlinks) goes through it, and with Links off for a note those
jumps open the note without moving in it (Outline says so). Each
webview registers a fresh session; requests are acknowledged after layout and
cancelled on newer navigation, reload or disposal. No URI-keyed pending reveal
survives successful delivery. Missing fragments show a message without moving
the caret or treating the existing note as missing.

The window half also supplies exact href ranges for precise local inline links
in VS Code's built-in Markdown editor. A signed source/version ticket checks the
clicked text, workspace containment and source group before native `openWith`.
The normal document-link provider takes precedence over overlapping built-in
links. VS Code's separate definition gesture may open the same target first;
that matching transition is allowed while unrelated departures, source edits and
caret movement away from the href cancel delivery. Native cross-file Back keeps
the source location; the destination's precise-jump history remains per pane.

For unresolved styling the host reads the note's `unresolvedLinks` from the
vault index. The webview asks for that set once when it starts, and the host
sends it again whenever the vault re-resolves links and the set has changed,
for example after the target note is created or the user types a new link.
The webview keeps the set in a CodeMirror state field, and the wikilink
renderer adds `is-unresolved` to rendered links whose path is in it.

## Files

- `suggestions.ts`: plugin-owned completion trigger through `suggest/trigger`,
  reading the text typed after `[[`, or in the parentheses of a Markdown link
  (`[text](`), with `src/markdown/link-trigger.ts`, which Suggestions' native
  text editor half reads too.

- `native-host.ts`: window-scoped native link registration through the host services `dialogs`, `settings` and `navigation`.
- `manifest.ts`: link settings and insert/follow/side command contributions.
- `api.ts`: typed link claim events.
- `protocol.ts`: session readiness, acknowledged navigation, missing-fragment,
  open and unresolved-link schemas.
- `target.ts`: scheme detection, link path/fragment parsing and unresolved keys.
- `navigation-host.ts`: per-panel readiness, session identity and cancellation.
- `host.ts`: unresolved sets, source authorization, default opening policy and
  the clipboard for Copy Link, Copy URL and a callout link's Copy.
- `caret-link.ts`: the link or reference link at a caret, and the focus guard of the caret keys.
- `follow-caret.ts`: Follow Link, Open Link in New Tab and Open Link to Side,
  their keys in the editor's keymap, and the `links` service cells use.
- `clicks.ts`: where a click on a rendered link opens.
- `menu-link.ts`: the note's right-click menu on a link: which link it is,
  what kind, and which items and editing items the menu keeps.
- `link-actions.ts`: what Edit Link selects and Copy Link / Copy URL ask for.
- `link-source-at.ts`: the link, embed or URL at a position as the note writes
  it, and the part of it Edit Link selects.
- `copied-link.ts`: the new link Copy Link writes.
- `webview.ts`: decoration (including unresolved styling), click
  handling, navigation and Insert Wikilink (in the note menu's Insert submenu as
  Internal Link).
- `navigate.ts`: webview fragment navigation (top-of-viewport jump).
- `scroll-to-top.ts`: fragment / outline / Search-match jumps use `y: "start"`
  and hold the target there (`EditorService.holdAtTop`) while the layout
  settles. The first scroll already leaves room for the sticky bar the target
  will have (`pinnedChromeHeight`: its ancestors, from the heading index, not
  the bar on screen, which belongs to the place the jump leaves), so the
  heading is never painted under the bar. What the bar turns out to be
  (CodeMirror re-measures its row height from whichever short lines are drawn
  after the jump, or the bar is not there yet) is corrected in the frame of
  the jump, after CodeMirror's measuring and before that frame is painted:
  one painted frame, at the final place. The margin then follows a bar that
  draws late or changes height for about a second and a half, a few times at
  most, until the reader scrolls. It never goes below the room the jump
  reserved, and a correction that would only undo the one before it ends the
  looking, keeping the taller margin: near the start of the note the parent
  heading can still be on screen (not pinned, so no bar), and taking the room
  back would scroll it away, bring the bar over the target and, putting it back,
  the parent again.
- `links.test.ts`: target parsing, caret lookup and reference-link units.
- `host.test.ts`: source identity, scheme policy (editor links by workspace trust and file containment), side opens and handler lifecycle.
- `test/unit/links/unresolved.test.ts`: unresolved keys, styled decorations and
  the host's set updates.
- `links.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.
- `test/unit/links/menu-link.test.ts`: which element the menu takes a link from.
- `test/unit/links/link-menu.test.ts`, `link-source-at.test.ts`,
  `copied-link.test.ts`: the menu's context, Edit Link's selection and the
  copied links.
- `test/unit/links/create-from-menu.test.ts`: what Create This Note may make.
- `test/unit/links/flash-css.test.ts`: the target flash paints a colour VSCodian defines.

## Services, events and settings

Listens to `suggest/trigger` for its own completion syntax: wikilinks and
Markdown link destinations.

Webview injects `editor`, `livePreview`, `commands` and `rpc`; host injects `rpc`,
the host services `dialogs`, `settings`, `navigation`, `clipboard` and `workspace`, `vault`, `resources` and, optionally, `vaults`. Webview provides `links` for focused-editor
caret following; host provides no service. Queries `link/click`,
`links/open` and `links/followToken` with bail semantics: when Follow Link,
Open Link in New Tab or Open Link to Side finds no link at the caret,
another plugin may follow its token there (Tags searches a tag). Settings: plugin enabled (true),
`links.newLinkFormat` (shortest), `links.useWikilinks` (true), `links.folderNote`
(`index.md`), `links.focusNewTab` (true), and native `files.newNoteFolder` and `files.newNoteTemplate` for creation. The editor binds Alt+Enter, Mod+Enter and Mod+Alt+Enter, Obsidian's defaults, which are VS Code keybindings too.

## Limits and differences from Obsidian

The native adapter rechecks containment and symlinks before opening or creating.
The editor’s own scheme forwards the original URL in trusted workspaces. In
Restricted Mode the host refuses remote workspace targets and editor file targets
outside the workspace folders, and asks before opening other editor links.
Other application schemes require confirmation. Script, data, command and file
schemes are refused. That scheme policy, and percent-decoding of the path, apply to
Markdown and autolink destinations. A wikilink is a vault path or alias, so a
colon or a bare `%` is part of the name (`[[Meeting: notes]]`,
`[[100% done]]`). Unresolved styling uses that same literal path, so a
wikilink is not percent-decoded when deciding whether it is dimmed.
Unresolved wikilinks can create notes. Basename Markdown destinations
(`Note`, `Note.md`) create too; relative Markdown paths stay open-only on a
click or Follow Link, and only Create This Note in the menu makes them.
A note made this way, by the quick switcher or by a Forward links row starts
with the new-note template (`files.newNoteTemplate`, Obsidian's Default
template for new notes, read in Obsidian 1.16.2): the text of that file, from
the vault root, with `.md` added when no file is at the path as written. An
open template gives its unsaved text. Only `{{date}}`, `{{time}}` and their
`:FORMAT` forms are filled in, with `YYYY-MM-DD` and `HH:mm` (not the
Templates settings); names, ordinals, AM and PM, week numbers and long formats
such as `LL` are those of the display language, as Moment.js's locales write
them (`src/markdown/moment-locale-rules.ts` covers VS Code's display languages;
another takes `Intl`'s names and long dates with English ordinals and weeks).
`{{title}}`, the properties block and the links stay as written. A link to a
missing `.base` or `.canvas` makes that file, empty, with no template. A template
that is not found, under a name that starts with a dot, outside the vault or
behind a symbolic link out of it leaves the note empty, and a warning names it,
with a button that opens the setting; it says so when the value comes from the
vault's app.json. Where Obsidian offers a file picker that marks a
missing file, this setting is a text field.
A click that would create a note the index does not know waits up to 5 seconds
for the vault's files to be listed (not for its notes to be parsed), so it
cannot duplicate a note not yet listed; if listing takes longer, nothing is
created and a message says so.
Markdown clicks try a bare name beside the note first, then at the vault
root. A path like `assets/image.png` tries the vault root first, then the
note's folder. If the direct paths miss, navigation checks the index's match
on disk before creating anything. This lets a path suffix still open
`old/assets/image.png` after a note moves to `new/`. The same vault containment
checks apply to every candidate. A leading `/` starts at the vault root.
Paths beginning with `./` or `../` start beside the note and drop any `..`
above the root. On their own, `.`, `..`, `./` and `../` name a folder, never a
note: the index resolves them to no file, and a click treats them as a folder.

Unresolved styling applies to wikilinks and Markdown links in Live Preview
while they are rendered, to wiki / Markdown / embed link source in source
mode, and to both kinds of link inside embedded notes. Obsidian 1.15.0 dims
only wikilinks in Live Preview (its embeds and Reading view dim both), so
the dimmed Markdown links in Live Preview are VSCodian's own. A link typed just
now is dimmed optimistically when its last segment names no file in the vault
(a note's basename or alias, or another file's name with its extension;
excluded files count, since links to them resolve); the open-note overlay
re-index still refreshes the authoritative unresolved set shortly after. In a
vault with more than 150,000 such names the optimistic dimming is off. Host
claim handlers may override default opening.

File-location fields are validated by this plugin's schema and exposed as
`files.newNoteFolder`, `files.newNoteTemplate` and `files.attachmentFolder`.
The native note-creation pipeline (`src/host/new-note.ts`) consumes the first
two; the Attachments plugin saves dropped/pasted images using the latter.
`useWikilinks` controls suggestion acceptance; explicit Insert Wikilink retains
wiki syntax. The webview's trigger carries it, so that Shift+Enter writes the
right link even before the list has answered. New-link format still controls the path of a new link, wikilink or
Markdown.

`links.focusNewTab` is Obsidian's Always focus new tabs. Off, a link opened in
a new tab (Open Link in New Tab) or beside (Open Link to Side) is shown with
VS Code's `preserveFocus`, and a heading or block it names is scrolled to
without moving the focus either. The tab is not opened in the background (a
heading it names needs its page to exist), so it still becomes the visible one
in its group, unlike Obsidian, where the old tab stays in front; a PDF always takes the focus
(VSCodian PDF's Open Location command has no such option).

A reused side-open destination must be unambiguous among same-note panes;
otherwise navigation fails clearly rather than choosing another pane. Ordinary
local jumps also participate in the editor's per-pane precise-jump history.

Native integration currently covers inline `.md`/`.markdown` links with heading
or block fragments in local workspace Markdown files. Reference-style links,
remote files, external links and native line/column fragments keep the built-in
route. Command links do not receive VS Code's side-open modifier context; this
route uses the source group. A manual switch to the exact expected target cannot
be distinguished from the built-in definition gesture through the public API.

Follow Link, Open Link in New Tab and Open Link to Side follow what
Obsidian 1.15.0's commands do: a link, a full or collapsed reference link
(`[text][label]`, `[text][]`) through the note's definition of the label,
matched as CommonMark matches labels, or a tag, which searches for it. A
shortcut reference (`[label]`) is not followed, as in Obsidian. Obsidian
opens a reference link's destination only when it has a scheme (a web or
`mailto:` link) and names labels as written; here a destination naming a
note opens it, as `[text](note)` does. Their keys below follow the same.

Alt+Enter (Follow Link), Mod+Enter (Open Link in New Tab) and Mod+Alt+Enter
(Open Link to Side) are Obsidian 1.15.0's default keys, bound since the
owner's decision of 2026-11-21 (before it Alt+Enter was Page Preview's key
and Mod+Enter followed in place). They are in the editor's own keymap, which
stops the event so VS Code does not run its binding a second time, and are
VS Code keybindings scoped to the focused note. They follow what the
commands follow, through the same navigation and trust checks as a click,
but only for a collapsed caret in the editor that has the focus: property
inputs, dialogs, the Vim prompt and text with nothing to follow keep the key.
The injected `links.follow(view, place, note)` service lets table cell
editors bind the same keys on their own text and caret; they pass the
note's text as `note`, because a reference link in a cell takes its
definition from the note, where the cell's own text has none, and the
commands do the same for the active cell. Each editor keeps its
contentDOM focus guard; focusing a cell never follows a link at the outer
editor's caret. The commands VS Code runs for the keys do nothing while the
focus is in such a field, since the key was the field's; from the Command
Palette they act on the caret where it was.

In VS Code a new tab is a tab of its own in the same group, one VS Code keeps
rather than a preview the next link replaces; the note stays open. A link
to a heading or block of the same note moves in place whatever the key,
except to the side, because VS Code shows a note once in a group (Obsidian
opens the note again in the new tab).

A right-click on a link offers Follow Link, Open Link in New Tab and to Side
(links to files), Edit Link, and Copy Link or Copy URL, as Obsidian 1.16.2
does (read in code). A bare web or e-mail address is a web link in Source mode
too. On a dimmed link that names a note (any wikilink, `[[gone.png]]`
included, or a Markdown link to a note, with folders or not) the first item
reads Create This Note, and the tab and side items are gone. A dimmed Markdown
link to another kind of file creates nothing and offers only Edit Link and
Copy Link. Edit Link shows the source with the target selected: all between a
wikilink's brackets, a Markdown destination without its title or `<>`, a
reference link's label, or a whole bare URL. It is absent in a read-only note
and on a link drawn in a callout or embedded note. Copy Link writes a new link
to the same target in the vault's style and New link format, without alias or
`!`; a missing image, media file or PDF keeps its name, where Obsidian adds
`.md`. Copy URL copies the address the note names, with backslash escapes and
entities resolved (`\(` is `(`, `&amp;` is `&`) and nothing normalised, where
Obsidian normalises it; from a link drawn in a callout or embedded note it
copies the drawn address, which may be percent-encoded. On a link to a file
with nothing selected, Live Preview leaves out Cut, Copy, Paste, Paste as
Plain Text and Insert; Format and Highlight are left out on every link. The
word macOS selects under a right-click does not count as selected, then or at
the next right-click (`src/webview/ui/menu-selection.ts`). A link in a drawn
callout also has Copy, for the text it shows. Edit Link and Copy Link are
commands too, for the link at the caret.

These items are in the note's menu only. A table in Live Preview opens its own
cell menu, which has none of them; in Source mode a link in a table has them.
A rendered image embed has no menu items of its own here.

Clicks follow Obsidian 1.15.0's Live Preview (`Keymap.isModEvent`) except for
a plain click: Mod-click opens a new tab, Mod+Alt-click the side and a middle
click a new tab; Obsidian's Mod+Alt+Shift-click (a new window) opens the side
here. A plain click on a rendered link reveals its source and places the
caret (BH-020, owner decision), where Obsidian follows the link; a plain
click on a link rendered as HTML (in a table cell, callout or embed) follows
it here. An `<a>` written in a line of the note shows its source on a plain
click, like every link there, and Enter on it, once it has the focus, follows
it. Alt-click places one caret to edit the link (for an `<a>`, at the start of
its text),
Shift-click extends the selection.
