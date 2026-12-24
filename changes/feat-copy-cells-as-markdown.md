- Markdown: a table's right-click menu no longer closes the cell being edited,
  so its Cut, Copy and Paste act on the cell's text.
- Markdown: Shift+Tab in a table's first header cell adds an empty header row
  above, and Tab or Shift+Tab over selected cells move from where the
  selection started, or after a paste over them from the last cell written.
  The cells stay selected, and an outline marks the cell Tab has reached.
- Markdown: cutting or deleting a table's first or last rows leaves an empty
  line there with the caret on it.
- Markdown: copying or cutting table cells puts a Markdown table on the
  clipboard, with HTML for spreadsheets, instead of tab-separated text, from
  the keys, the cell menu and VS Code's Edit menu alike. One selected cell
  copies as its text.
- Markdown: text copied inside a cell pastes with `|` and line breaks instead
  of `\|` and `<br>`; with only a caret it is the caret's line, which pastes at
  a caret as a line of its own.
- Markdown: a table's menu over several selected cells has Delete selected
  cells, which removes them as Backspace does.
- Markdown: after an arrow key leaves selected cells, a paste goes in at the
  caret instead of replacing the whole cell.
- Markdown: cutting a block of cells leaves the caret in its first cell.
- Markdown: a paste over selected cells repeats one row or column across them,
  puts several lines into each cell of a one-row selection, and carries column
  alignments.
- Markdown: Ctrl/Cmd+V over selected cells pastes into them, not into the text
  beside the table.
