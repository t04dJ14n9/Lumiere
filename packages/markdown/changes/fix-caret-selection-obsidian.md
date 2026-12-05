- Changed: the Live Preview selection fills each row's line-height box
  with square corners (it hugged the glyphs with rounded corners), and the
  caret (Vim off, Vim normal, visual and insert) is the character's font
  box high, centred in its row, as in Obsidian. `vim.caretStyle:
  "vscodevim"` keeps the full-line-height caret and leaves the character
  under Vim's visual block untinted. A native caret with Vim off follows
  Obsidian's.
- Changed: the selection takes VS Code's `editor.selectionBackground` and
  `editor.inactiveSelectionBackground`, still drawn in front of the text,
  screen-blended on dark themes and multiplied on light ones. The layer
  blends only with what CodeMirror's scroller paints, so over plain text it
  shows VS Code's colour as it is, and over a code block, inline code or a
  highlight it lightens (darkens) that background instead of vanishing.
  Mermaid labels keep the opaque accent mix, and high-contrast themes the
  accent tint. The `obsidian` Vim caret takes `editorCursor.foreground`
  instead of `button.background`.
- Fixed: changing `vim.caretStyle` redraws the caret and the selection at
  once (the profile is compared on every update), and the caret layer
  clears a variable the new appearance does not set, such as the
  `codemirror` caret colours, instead of keeping the old profile's.
