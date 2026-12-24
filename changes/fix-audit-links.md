- Markdown: renaming the note a linked image points to keeps the image
  instead of deleting it from the link.
- Markdown: headings with underscores (`MAX_BUFFER_SIZE`) keep them, so links,
  embeds, the Outline and Rename Heading find them.
- Markdown: headings keep angle-bracket text such as `Vector<T>`, so links to
  them work and the Outline shows it.
- Markdown: clicking a link while the vault is still being indexed waits for it
  instead of creating an empty duplicate of an existing note.
- Markdown: Follow Link from the keyboard opens `<angle bracket>` and escaped
  destinations as a click does.
- Markdown: Rename Heading no longer turns a link to the heading's block id
  into a link to its whole section.
- Markdown: renaming a folder with a folder note keeps `[[Folder]]` links
  naming the folder.
- Markdown: `[x](folder/)` links update when the folder note is created or
  deleted.
- Markdown: adding, renaming or deleting a folder that an index note links to no
  longer freezes VS Code.
- Markdown: a new `.markdown` note keeps its extension, and templates title it
  without one.
