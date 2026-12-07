- Markdown: a link to a note by a trailing part of its path, such as
  `[[daily/2024.01.05]]` or `[[people/Dr. Smith]]`, now finds the note; the
  dot in its name was taken for a file extension.
- Markdown: renaming a note to a name with `#`, `|`, `^` or `]]` no longer breaks
  the wikilinks to it. Those links are rewritten as Markdown links, with the
  alias as their text, instead of naming another file or none.
- Markdown: notes named `.MD` or `.markdown` are found like `.md` notes by the
  quick switcher, link suggestions, Unlinked mentions in Backlinks and
  Outgoing Links, and the template picker. The switcher no longer offers to
  create a second note beside one.
- Markdown: one note that cannot be read no longer stops every `[[^^` block
  search.
- Markdown: the graph says the index is partial only when the vault holds
  50,000 notes, not 50,000 files of any kind.
- Markdown: deleting one of two files whose names differ only in case
  (`Note.md` and `note.md`) no longer makes the other unfindable by a link in
  another case.
- Markdown: Backlinks with Unlinked mentions open stays on the right note and
  shows its own lines when a refresh starts while an earlier one is still
  reading the vault.
