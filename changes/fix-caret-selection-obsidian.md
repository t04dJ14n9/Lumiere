- Markdown: the selection and the cursor blend together as in Obsidian.
  The selection fills each row's whole line height, with square corners
  and no gap between lines (a heading's space above it stays untinted),
  and the cursor is as tall as the character, centred in its row, so it
  sits inside the selection instead of poking out above and below. The
  same holds for Vim's block cursor; in Vim's visual mode the selection
  now runs on under the block. Setting `lumiere.markdown.vim.caretStyle`
  to `vscodevim` keeps VS Code's full-height cursors.
