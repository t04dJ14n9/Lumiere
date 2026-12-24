- Markdown: Adding, removing or editing one item of a list property keeps the
  other items as written, so `1.10`, `007` and long IDs are no longer changed,
  and item comments stay.
- Markdown: A property added to JSON (`{…}`) properties can be given a value,
  and the rest of the block keeps its layout. Editing a list there now works.
- Markdown: A comment line after a list property no longer turns the list into
  `[a, b]` or stops it from being changed.
- Markdown: An empty property with a comment on its line can be given a value.
