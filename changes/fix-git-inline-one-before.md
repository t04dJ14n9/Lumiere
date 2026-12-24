- Markdown: with inline Git changes on, a table, code block, math or
  properties changed in several places shows one "Before" that is the
  committed block, not one copy per change mixing old and new text.
- Markdown: **Restore** on that "Before" puts the whole block back in one undo
  step, and stays usable when the block could not be restored.
- Markdown: inline Git changes no longer draw a "Before" table as plain text
  when a column's alignment changed.
- Markdown: inline Git changes show a "Before" above a changed table written
  without leading pipes, which showed no change at all, and the diff editor
  marks such a table row by row.
- Markdown: a table row added or removed marks its "-" cells too.
- Markdown: **Restore** on a "Before" or "Removed" block, and **Revert** in the
  change peek, no longer scroll the note to the caret.
- Markdown: with inline Git changes on, typing in a cell of a changed table no
  longer loses the keyboard after the first letter.
