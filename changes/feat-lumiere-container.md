- Markdown: a **Lumiere** icon in the activity bar opens a side bar of its own
  for the vault views: **Backlinks**, **Forward Links**, **Markdown Outline**
  and **Tags** now live there, as Obsidian's sidebars do, instead of in the
  Explorer. The Explorer keeps VS Code's own Outline, and Lumiere PDF's PDF
  Outline and PDF Bookmarks stay in it beside the PDF. Backlinks, Forward
  Links and Markdown Outline show in the new side bar, and Tags is collapsed
  until you open it. **View: Show Lumiere** opens it. Markdown Outline stays
  in view whichever editor is in front and says to open a note in Lumiere when
  none is; it no longer hides VS Code's native Outline in the Explorer for
  the note. A view you moved before keeps its place: use **View: Move View**
  to put one in the Explorer, the secondary side bar or the panel, or drag it,
  and **View: Reset View Locations** to put every view back.
- Markdown: **Backlinks** and **Forward Links** are on by default, as in
  Obsidian, and Backlinks' status bar count with them. Turn off
  `lumiere.markdown.plugins.backlinks.enabled` or
  `lumiere.markdown.plugins.outgoingLinks.enabled` to hide one.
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
- PDF: leaving a PDF for a note or for code restores VS Code's native
  **Outline** in the Explorer, which the PDF had hidden for PDF Outline. A
  note's Markdown Outline now lives in the Lumiere side bar and no longer
  keeps the native Outline hidden. If you leave the PDF while another side
  bar, such as Lumiere's, is showing, the Explorer is not brought up over it:
  the native Outline comes back the next time you leave a PDF with the
  Explorer showing.
