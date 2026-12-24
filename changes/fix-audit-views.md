- Markdown: expanding **Unlinked mentions** in Forward Links no longer
  stalls a large vault: the active note is parsed once, not once per note.
- Markdown: Unlinked mentions finds Chinese and Japanese note names inside
  running text, and Latin names written against it.
- Markdown: a query with a URL, `std::vector` or a Windows path searches for
  that text instead of a property.
- Markdown: Backlinks no longer reads and parses every linking note after a
  typing pause that changes no link.
- Markdown: Quick Switcher's recent order follows the note you are viewing,
  not only the order notes were opened in.
- Markdown: Forward Links and `query` blocks sort Note 2 before Note 10.
- Markdown: a `query` block in a callout or list, or over several lines, no
  longer finds its own note by its own words.
- Markdown: changing a Backlinks or Forward Links sort or context setting
  updates the view at once.
- Markdown: a note with many section or block embeds of one large note
  renders them with far less work.
