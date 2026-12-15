- Markdown: a **Lumiere** icon in the activity bar opens a side bar of its own
  for Lumiere's views. **Markdown Outline** and **Tags** (and **Backlinks** and
  **Forward Links**, when you turn them on) move there from the Explorer, as
  Obsidian keeps its sidebars apart from the file explorer, and **PDF
  Outline** and **PDF Bookmarks** from Lumiere PDF join them. The container is
  always there and each view says what it waits for ("Open a note in Lumiere…",
  "Open a PDF…") instead of appearing and vanishing with the tab in front, so
  switching between a note, a PDF and code no longer changes the Explorer's
  sections. **View: Show Lumiere** opens it. A view you moved before keeps its
  place; **View: Move View** puts one in the Explorer, the secondary side bar or
  the panel, and **View: Reset View Locations** puts every view back.
- Markdown: Markdown Outline no longer hides VS Code's own **Outline** in the
  Explorer while a note is open and brings it back afterwards.
- Markdown: the **Tags** view starts as Obsidian's does: a flat list, most
  used first. Turn on **Show Nested Tags** (or
  `lumiere.markdown.tags.viewNested`) to nest `a/b` under `a`. The title bar's
  sort item now cycles Obsidian's four orders, most used first, least used
  first, name A to Z and name Z to A (`lumiere.markdown.tags.viewSort` takes
  `frequency`, `frequencyReverse`, `name` and `nameReverse`).
- Markdown: **Follow Cursor** in Markdown Outline is off by default, as in
  Obsidian, and with it off every heading starts open. Turn it on in the
  view's **...** menu, or with `lumiere.markdown.outline.followCursor`, to
  select the current section as the caret moves.
- PDF: **PDF Outline** and **PDF Bookmarks** live in Lumiere's own activity-bar
  container (**View: Show Lumiere**) instead of the Explorer, and are there
  whether or not a PDF is in front; with none open they say to open one. A PDF
  no longer hides VS Code's native **Outline** in the Explorer, and leaving a
  PDF no longer brings the Explorer up over the side bar you chose.
