- Changed: the Live Preview selection fills each row's line-height box
  with square corners (it hugged the glyphs with rounded corners), and the
  caret (Vim off, Vim normal, visual and insert) is the character's font
  box high, centred in its row, as in Obsidian. `vim.caretStyle:
  "vscodevim"` keeps the full-line-height caret and leaves the character
  under Vim's visual block untinted. A native caret with Vim off follows
  Obsidian's.
- Changed: the selection takes VS Code's `editor.selectionBackground` and
  `editor.inactiveSelectionBackground`, drawn in front of the text with
  `lighten` (dark themes) or `darken` (light themes), which paints exactly
  that colour over the background while glyphs keep theirs; high-contrast
  themes keep the accent tint. The `obsidian` Vim caret takes
  `editorCursor.foreground` instead of `button.background`.
