- Markdown: the selection and the cursor blend together as in Obsidian.
  The selection fills each row's whole line height, with square corners
  and no gap between lines (a heading's space above it stays untinted),
  and the cursor is as tall as the character, centred in its row, so it
  sits inside the selection instead of poking out above and below. The
  same holds for Vim's block cursor; in Vim's visual mode the selection
  now runs on under the block. Setting `lumiere.markdown.vim.caretStyle`
  to `vscodevim` keeps VS Code's full-height cursors.
- Markdown: the selection and the cursor take VS Code's own colours. Over
  plain text the selection is your theme's `editor.selectionBackground`
  (and `editor.inactiveSelectionBackground` when the editor is not
  focused), as in VS Code's editor; over a code block, inline code or a
  highlight it tints that background (lighter on dark themes, darker on
  light ones) and the text stays readable. Vim's block cursor is the
  theme's cursor colour instead of the button accent. High-contrast themes
  keep the outline-friendly accent tint.
- Markdown: switching `lumiere.markdown.vim.caretStyle` while Vim is on now
  redraws the cursor and the selection at once, instead of after the next
  keypress, and a cursor colour one style sets (`codemirror`) no longer
  stays after switching to another, or when Vim leaves normal mode for insert.
