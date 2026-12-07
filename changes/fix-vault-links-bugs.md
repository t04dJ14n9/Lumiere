- Markdown links such as `[[daily/2024.01.05]]` find a nested note with a dotted
  name when the existing file and folder-note lookups find no match.
- Markdown keeps wikilinks on rename when the new name fits. A name with `#`,
  `|`, `]]` or a trailing `]` gets a Markdown destination that reaches the
  renamed file. PDF page and height parameters survive the rewrite.
- Markdown recognizes `.MD` and `.markdown` notes in Quick Switcher, link
  suggestions, Unlinked mentions and the template picker. Quick Switcher and
  suggestions show the long extension so sibling notes can be distinguished.
  Quick Switcher matches pasted note paths and offers Create for a distinct path.
- Markdown skips unreadable notes in vault-wide block searches and Backlinks'
  Unlinked mentions. Backlinks follows the latest note during overlapping refreshes.
- Markdown's graph uses the vault listing's partial state, including when the
  walk ends with folders still unvisited.
- Deleting a file with a case-variant sibling preserves case-insensitive links
  to the surviving file.
