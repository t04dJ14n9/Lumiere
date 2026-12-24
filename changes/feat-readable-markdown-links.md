- Markdown: with Use [[Wikilinks]] off, and everywhere else a Markdown link is
  written (suggestions, dropped and pasted files, link updates, Copy Link for
  Notes), names stay readable: only what would break the link is
  percent-encoded, so Chinese and emoji appear as they are. Existing links are
  not rewritten to change their encoding.
- Markdown: Markdown links now follow New link format. With the default,
  shortest, a unique name is written alone instead of a path relative to the
  note; Path from vault folder starts the link with `/`. A link that had a
  leading `/` keeps it when its file moves.
- Markdown: a suggested Markdown link shows the file's name without its
  folder, a heading as its line has it (its plain text when the line holds a
  link), or nothing for a block, with the caret between the brackets. A heading or block of the note itself is linked by
  `#` alone, a path typed before `#` is kept, and Shift+Enter, Enter with no
  match and an alias picked after `|` write a Markdown link too.
- Markdown: a destination typed inside `[text](` completes in the New link
  format, from the vault root after `/` and from the note's folder after `./`
  or `../`.
- Markdown: a picked heading is linked by its line as written, marks and link
  syntax included (`#_Next_%20steps`), in both link styles, so Obsidian finds
  it.
- Markdown: with Use [[Wikilinks]] off, an alias picked after `|` is written in
  the New link format; Enter with no match also converts a missing block or a
  missing heading of the current note; and `#` or `^` on a suggestion keeps a
  `[[Plan.md#]]` draft until a heading or block is picked.
- PDF: Copy Link for Notes and Copy Link for Agents percent-encode a path by
  the same rule, which now covers `?`, `\` and backticks too.
- Markdown: a PDF's Backlinks lists a Markdown link that names it by file name
  from any folder, as a click on the link opens it.
- PDF: a passage shows its overlay for every Markdown link that opens the PDF
  when clicked, one that names it by file name from another folder included.
- Markdown: deleting a note also offers the attachments its Markdown links name
  by file name alone, and opening a PDF or picture through a link, a base or a
  view no longer asks whether to add it to the note.
