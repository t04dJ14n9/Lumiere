- Markdown: a property is a link when its whole value is one `[[wikilink]]` or
  `[text](note.md)`. Backlinks, the graphs, Forward Links, Bases and renaming
  now agree: a Markdown link in a property is a backlink and follows a rename.
- Markdown: as in Obsidian, a link inside other text in a property
  (`see [[A]]`) and an embed (`![[A]]`) there are no longer links: they are
  not backlinks, and renaming `A` leaves them as they are.
- PDF: a Markdown link to a PDF that is a property's whole value is shown on
  the PDF as a backlink, like one in the note's text.
- Markdown: Backlinks, its status bar count and the Tags view no longer keep a
  note's old row after it is deleted or renamed outside an edit.
