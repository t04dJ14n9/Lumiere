- Markdown: a rewrite of the note from outside (an agent, git, a formatter)
  around selected text no longer leaves the editor read-only or lets the next
  key replace the new text; the caret lands after the replacement.
- Markdown: clicking below a callout, diagram, image, note embed or HTML block
  that ends the note puts the caret at the end of the note.
- Markdown: a table that starts or ends the note can be typed around. A click
  below it (or above it) opens an empty line, and text typed or pasted at that
  end of the note no longer lands on the other side of the table.
- Markdown: a note that ends right after its properties can be typed in, and
  text pasted there goes on a line of its own, not onto the closing `---`,
  which broke the properties. A note that is only a table can be typed in too.
- Markdown: switching to Source mode while typing in a property keeps what was
  typed instead of losing it, and from a table cell or a property the keyboard
  stays in the note.
- Markdown: `<!-- -->` comments take the same quiet colour as `%%` comments.
