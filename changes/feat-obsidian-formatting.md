- Markdown: Bold and the other formats now decide once for all carets and
  selections: two carets in a word no longer double it, and the format goes on
  unless every selection already has it.
- Markdown: Ctrl/Cmd+B and I with the caret right before the closing marks now
  step past them instead of removing the format. The menu and the Command
  Palette still remove it there.
- Markdown: an empty `****` (or other pair) that a format wrote is taken out
  again when you leave it or press Escape, and Enter after the text typed in a
  Ctrl/Cmd+B or I pair no longer splits the closing marks onto a new line.
- Markdown: Set Heading on a list item or task puts the `#` after its marker,
  so it stays a list item.
- Markdown: Swap Line Up and Down and Alt+Up and Down no longer move a line
  into or out of the note's properties.
- Markdown: Insert Code Block, Insert Math Block and Insert Callout inside a
  block of that kind now turn it back into plain text.
- Markdown: Insert Link, Wikilink and Embed inside a still-empty link remove
  it instead of nesting another.
- Markdown: the right-click Format submenu has Math, Comment and Clear
  Formatting, and the Insert submenu has Internal Link; its Link item is now
  External Link.
