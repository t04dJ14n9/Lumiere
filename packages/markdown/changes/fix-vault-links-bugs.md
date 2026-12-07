- Fixed: a link to a note by a trailing part of its path (`[[daily/2024.01.05]]`,
  `[[people/Dr. Smith]]`) resolves; the suffix match took the text after the
  last dot for a file extension. It now tries the name as written, with `.md`
  and with `.markdown`, as an exact path does.
- Fixed: renaming a note to a name a wikilink cannot spell (a `#`, `|`, `^` or `]]`
  in it) wrote that name into its wikilinks, which then named another file or
  none. Such a link is written as a Markdown link (the alias is its text, the
  `!` of an embed, the `#subpath` and a table row's escaped pipes are kept, and
  the destination is percent-encoded, with a `|` as `%7C`); a lone interior
  bracket stays a wikilink. Rewritten property links follow subsequent renames.
- Fixed: the quick switcher, link suggestions, the unlinked mentions of
  Backlinks and Outgoing Links and the template picker tested the extension
  for `md` only, so `Note.MD` and `Note.markdown` were left out and the
  switcher offered Create, which made a duplicate. They use the shared
  note-extension check (`isMarkdownPath`), and strip the extension with
  `withoutNoteExtension` rather than three characters.
- Fixed: `[[^^` read every note's text together, so one unreadable note
  rejected the whole query. An unreadable note is left out and read again by
  the next query.
- Fixed: the graph counted all files, not notes, against the 50,000 at which
  the vault stops indexing a kind of file, and showed the partial-index notice
  for a vault with many attachments.
- Fixed: `FileTable` dropped the case-insensitive slot of two case-variant
  files when the one holding it was deleted, so the other was found only by its
  exact case and its folder looked empty.
- Fixed: Backlinks' `setNote` cleared its caches before awaiting the note's
  lookup and set the note after, so overlapping refreshes could leave the older
  note selected, and a vault scan for Unlinked (or Linked) mentions started for
  a previous note kept writing its lines under the new note's rows. The latest
  call wins and a scan that finds the view has moved on drops its result.
