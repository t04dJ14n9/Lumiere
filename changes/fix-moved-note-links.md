- Markdown: moving a note keeps links that still reach the same file.
  If a link would break or open another file, Lumiere checks the replacement
  in the selected link format and uses the vault path when needed. A link
  to a root file can use `/X.md` to distinguish it from a new neighbour.
- Markdown: clicking `assets/image.png` now tries the vault root, the note's
  folder and then the indexed path suffix, so the link can still open
  `old/assets/image.png` after the note moves. Relative paths drop any
  `..` above the vault root. The folder links `.`, `..`, `./` and `../`
  name no note, so moving a note leaves them unchanged even when a note
  shares the folder's name.
