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

- `manifest.ts`: enablement and Insert Callout contribution.
- `webview.ts`: renderer, disclosure and command registrations.
- `edit.ts`: callout detection, pure insertion edits and the table-cell-guarded command.
- `remove.ts`: turning a callout back into plain text.
- `view-state.ts`: disclosure memory, live bindings and source remapping.
- `callouts.test.ts`: recognition and insertion units.
- `view-state.test.ts`: memory across renders, a second panel, and
  source-remapping units.
- `disclosure.test.ts`: title/chevron toggling and listener disposal.
- `../../../test/unit/callouts/interaction.test.ts`: body/button source editing (title folds).
- `callouts.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `commands`, `render` and `livePreview`; provides no service.
Listens to `render/postProcess`; emits no kernel events. Contributes `folds` to
editor view state. `vscodian.markdown.plugins.callouts.enabled` defaults to true.
Insert Callout has no default keybinding.

## Limits and differences from Obsidian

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
