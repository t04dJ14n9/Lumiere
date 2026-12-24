# Callouts

Displays Obsidian-style callouts, including nested and foldable callouts, in Live
Preview. Insert Callout inside a callout removes it (Obsidian 1.16);
elsewhere it wraps selected lines, or, with a collapsed caret that only
whitespace precedes on its line, inserts a Title/Contents callout template at
the caret; the caret reveals callout source. As in Obsidian, a type is any
text but `]` (`[!笔记]`, `[!my type]` as `my-type`), and what follows a `|` is
metadata that CSS snippets select with `data-callout-metadata` (`[!note|wide]`).
An alias keeps its written type in `data-callout` (`[!tldr]` is
`data-callout="tldr"`, with the icon and colour of `abstract`), so snippets
that select an alias match, as in Obsidian.

`> [!PDF|red]`, the callout PDF++ and Copy Link for Notes write for a quoted
passage, is titled PDF (unless a title is written), has a highlighter icon and
takes the colour of the highlight: a name from `vscodian.pdf.linkColors` or
`r,g,b`, yellow otherwise. Changing the setting recolours open notes.

A right-click on a drawn callout offers Edit Callout, which selects its
source, and Change Callout Type…, as Obsidian 1.16.2's menu does (read in
code); the command of that name does the same for the innermost callout at
the caret. With no text selected the menu on a drawn callout also leaves out
what acts at the caret, which may be far off: Cut, Copy, Paste, Paste as Plain
Text, the Format, Highlight and Insert submenus and Rename Heading…; a link in
it has Copy for its shown text (Links). A quick pick lists Obsidian's eleven types with icons, the current
one (aliases included) ticked and selected, then None, then the other type
ids; typed text that matches none is offered as a custom type, written as
typed. Choosing replaces only the type, keeping `|metadata`, the fold sign and
the title; None removes the first line and, from each of the rest, the
callout's `>` with one space or tab after it.
Both are one undo step, and absent in a read-only note. If the note changes
while the list is open, the answer goes to the callout with the same first
line; it is dropped when that line is gone or changed, or when the number of
callouts with that first line changed, so no other callout takes it.

## How it works

A block renderer recognizes callout blockquotes and uses the shared sanitized
render service. With every selected line in a callout, and the selection not
exactly one whole callout, the command takes the `[!type]` and one level of
`>` off it instead, a title staying as a paragraph of its own (`remove.ts`); a
whole callout selected is nested in a new one. Otherwise `edit.ts` wraps selected lines with blank lines around adjacent
text; a collapsed caret with only whitespace before it (column 0, indentation
or an empty line) inserts `\n> [!NOTE] Title\n> Contents\n` at the caret, which
leaves the rest of the line below the callout; whitespace before the caret
stays. Text before the caret, or any selection, wraps instead. The `NOTE` type
is selected and one editor transaction makes the insertion one undo step. As in Obsidian, the
command is refused (no edit) with the main caret or selection in a table cell,
including the end of a table's last row. Other carets do not block it.
The post-processor binds disclosures to panel-local memory.
As in Obsidian, a callout starts as its note says (`-` closed, `+` or no
sign open) whenever the note loads (an open, a second panel, a window
reload), and the reader's toggle lasts while the panel's view does. The
memory is a transient `folds` view-state contribution: carried when the
view moves (a rename, Back and Forward in the panel) and mapped across
renamed source identities, but not saved for a reload. Each pass owns its event listeners and
bindings; plugin disposal removes registrations and remaining pass handlers.
Foldable titles (and the fold button) toggle disclosure; a `-` callout starts
closed. Clicking the body or padding reveals and selects the whole callout
source, as does its Edit button. Dragging across the body selects its
rendered text instead, as in reading view, and Copy copies that text
(`src/webview/ui/rendered-text-selection.ts`). Typing replaces that visible selection. Links
and controls keep their own clicks; keyboard navigation can reveal source with
a caret.

## Files

- `manifest.ts`: enablement, Insert Callout and the callout menu contributions.
- `menu.ts`: the right-clicked callout, Edit Callout and Change Callout Type.
- `type.ts`: the callout on a line, the mark that finds a chosen one again,
  and the edits that retype or remove it.
- `rows.ts`: the type list's rows for what is typed.
- `protocol.ts`, `host.ts`: asking the host for a type with a quick pick.
- `webview.ts`: renderer, disclosure and command registrations.
- `pdf-colors.ts`: the colours of `[!PDF|…]` callouts; pure.
- `edit.ts`: callout detection, pure insertion edits and the table-cell-guarded command.
- `remove.ts`: turning a callout back into plain text.
- `view-state.ts`: disclosure memory, live bindings and source remapping.
- `callouts.test.ts`: recognition and insertion units.
- `../../../test/unit/callouts/change-type.test.ts`: retyping, removal, the
  list, its host and the menu items.
- `../../../test/unit/callouts/menu.test.ts`: which callout the menu and the
  command change, read-only notes, and a note rewritten under the open list.
- `view-state.test.ts`: memory across renders, a second panel, and
  source-remapping units.
- `disclosure.test.ts`: title/chevron toggling and listener disposal.
- `../../../test/unit/callouts/interaction.test.ts`: body/button source editing (title folds).
- `callouts.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Webview injects `editor`, `commands`, `render`, `livePreview` and `rpc`; host
injects `rpc` and the host service `dialogs`; neither provides a service.
Listens to `render/postProcess`; emits no kernel events. Contributes `folds` to
editor view state. `vscodian.markdown.plugins.callouts.enabled` defaults to true;
it reads VSCodian PDF's `vscodian.pdf.linkColors`.
Insert Callout has no default keybinding.

## Limits and differences from Obsidian

The type list is one quick pick, not a submenu with a second search box. None
takes one space with a `>` however many follow, where Obsidian 1.16.2 keeps it
before four, eight and so on (read in code).

Colors follow VS Code's theme rather than Obsidian assets. Live Preview zeros the
outer callout margin (as Obsidian CM6) and keeps nested callouts at `1em` vertical
margin; spacing is Obsidian 1.16's (16px padding, an 8px icon gap, the body
lined up with the title's text). Obsidian
1.15.0 keeps a callout's open or closed state only in the rendered callout
(code read, not observed running), so it resets to the note's sign whenever
the callout is drawn again, such as after its source was shown; VSCodian keeps
the reader's toggle through re-renders while the panel is open, and keys it
by the callout's text, so editing the callout (its sign too) starts it as the
note now says. Text and undo belong to VS Code. Exact colour parity
awaits the owner's manual comparison. The template-or-wrap condition follows
Obsidian 1.15.0's shipped code read; live 1.15.0 vault remeasure is still pending.
