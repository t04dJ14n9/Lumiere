- Changed: the Live Preview selection fills each row's line-height box
  with square corners (it hugged the glyphs with rounded corners), and the
  caret (Vim off, Vim normal, visual and insert) is the character's font
  box high, centred in its row, as in Obsidian. `vim.caretStyle:
  "vscodevim"` keeps the full-line-height caret and leaves the character
  under Vim's visual block untinted. A native caret with Vim off follows
  Obsidian's.
