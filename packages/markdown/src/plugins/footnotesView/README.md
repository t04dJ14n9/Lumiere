# Footnotes view

The **Footnotes** view in the Lumiere activity-bar container lists the active
note's footnotes in number order, and a click opens where one is defined. It
is Obsidian's Footnotes view core plugin (`footnotes:open`), and like it is
off until turned on (`lumiere.markdown.plugins.footnotesView.enabled`).
Footnotes render, preview and insert whether it is on or off: that is the
`footnotes` plugin.

## How it works

The plugin starts with the extension rather than after the first editor, so
the view and **Show Footnotes** work for a note open in VS Code's text
editor; starting only registers them. While the view is visible, it lists the
active note's footnotes from the vault index (`index.metadata(path).footnotes`),
which the indexing worker parses from the note's unsaved text after each
typing pause: the view never parses a note. It lists a note again when the
active tab shows another note (at once) and when the index publishes the note
(300 ms after a burst); while hidden it does nothing, and showing it lists the
note again.

Rows are named footnotes from their definitions and inline footnotes from the
references, in number order; a definition nothing references comes last. A
row's label is the number and the first line of the text, its tooltip the
whole text. A footnote referenced more than once lists each reference by line.
Each row's command carries the note's URI, the index revision of the note it
was listed at, the offset and what is written there (`[^label]` or `^[`). A
click jumps only if the note is still the active one, its revision is
unchanged, and the text still has that marker at the offset; otherwise it
lists the note again. The revision rises as soon as the note's text changes,
before the index parses it, and the marker check covers a parse of older text
published after a newer edit. A note in a text tab is revealed in that tab;
any other opens in Lumiere through the Links plugin (`shared/note-jump.ts`).

## Files

- `manifest.ts`: the view, Show Footnotes, the switch (off by default).
- `commands.ts`: the view and command IDs.
- `host.ts`: the plugin: registers the view, Show Footnotes and the row command.
- `view.ts`: which note is listed, when it is listed again, and whether a jump still holds.
- `tree.ts`: the listed rows as tree nodes, with their jump commands.
- `rows.ts`: a note's footnotes as rows (pure).

## Services and events

- Injects `vaults`, `activeEditor`, `editors`, `views`, `hostCommands`,
  `settings`, `dialogs`.
- Listens to `vault/changed` and `vault/resolved`, for the listed note's
  vault and path only.
- Setting: `lumiere.markdown.plugins.footnotesView.enabled` (default off).

## Limits and differences from Obsidian

- What Obsidian's pane shows in a row, whether it edits footnotes, and where a
  click lands are not verified (docs/PARITY.md).
- A reference with no definition is not listed: the footnote registry drops it.
- A note outside a workspace folder is not listed; the view says so.
- A click right after typing, before the index has parsed the note, lists the
  note again instead of jumping; the next click jumps.
