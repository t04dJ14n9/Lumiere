- Markdown: as in Obsidian, only `tags`, `aliases` and `cssclasses` are read
  from a note's properties. `tag`, `alias` and `cssclass` are ordinary
  properties now; rename them to keep their effect.
- PDF: the context keys `vscodian.pdf.hasSelection` and `vscodian.pdf.fit` are
  no longer set. No menu or default keybinding read them; a keybinding of your
  own can use `vscodian.pdf.hasTextSelection` for selected text.
