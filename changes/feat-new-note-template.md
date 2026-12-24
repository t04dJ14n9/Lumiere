- Markdown: a note VSCodian creates blank (following a link to a missing note,
  a Forward links row, the quick switcher) can start from a template, as in
  Obsidian 1.16: set `vscodian.markdown.files.newNoteTemplate`, or the vault's
  "Default template for new notes" is used. Only `{{date}}` and `{{time}}` are
  filled in; month and day names, ordinals, AM and PM, week numbers and long
  formats such as `LL` are written in VS Code's display language. A link to a
  missing `.base` or `.canvas` now makes that file, empty, not a Markdown note.
- Markdown: date formats now write week numbers and week years (`w`, `ww`,
  `gg`, `gggg`) and eras (`N`, `y`), in Templates and Bases too, where they
  were inserted as written with a message.
