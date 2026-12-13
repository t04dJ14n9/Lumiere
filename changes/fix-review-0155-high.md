- Markdown: Deleting notes no longer offers to delete a linked `.markdown`
  note (in any letter case), a file whose name another file in the vault
  shares, or a file that a click on the link would not open. A deletion whose
  files were not removed no longer replays its earlier attachment plan when the
  same files are deleted again. A link added while the question is open keeps
  its attachment, and a note whose links could not be read, or a vault past the
  file limit, offers nothing. A nested vault decides for the notes it owns.
- Markdown: The vault index tries a Markdown link's candidates in the same
  order a click does, so backlinks, renames and deletions name the file the
  link opens. A bare name finds the note's own folder's file before the
  vault root's, as a click always did; the index used to pick the vault root's.
- Markdown: Copy Link for Notes writes the note's path from its vault's folder,
  so a note in a nested vault copies a link that opens there.
- PDF: Copy Link for Notes writes the PDF's path from its vault's folder (the
  nearest `.obsidian` folder), so a PDF in a nested vault copies a link that
  opens in that vault's notes.
