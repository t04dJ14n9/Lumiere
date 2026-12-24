- Markdown: The Vault Graph shows notes that do not exist yet, as faint dots
  with their lines. Turning on **Existing files only** (off by default) hides
  them, as in Obsidian. A click on one creates the note and opens it, also in
  the Local Graph pane, even where a folder has the same name (Forward Links
  does the same now).
- Markdown: The Vault Graph draws vaults of up to 20,000 notes (it refused more
  than 2,000), and `graph.maxNodes` and `graph.maxEdges` default to 20,000 and
  100,000. Past 5,000 dots, hovering a dot no longer fades the rest (its
  neighbours turn the accent colour). The Local Graph pane still stops at 2,000
  dots.
- Markdown: The Vault Graph no longer refits or moves when a note is created,
  renamed or deleted.
- Markdown: Both graphs draw `.canvas` and `.base` files as notes, start new
  unlinked dots just outside the drawing, and ignore a drag on a dot.
- Markdown: Both graphs size dots by Obsidian's rule (hubs are larger, a
  self-link counts two), turn the hovered dot the accent colour with a ring,
  and label attachments and missing notes by their last name.
- Markdown: A Ctrl, Cmd or middle click in either graph opens the note in a new
  tab.
- Markdown: **Orphans** off now hides the dots with no line in the drawing as
  filtered.
