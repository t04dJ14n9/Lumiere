- Markdown: moving a note now updates only the links in it that would name
  another file from its new folder, as Obsidian does. A rooted link
  (`/folder/Note.md`), a link by vault path or a link by name that still names
  its file keeps its text, where Lumiere used to rewrite it in the **New link
  format** and drop the leading `/`. A `./` or `../` link that points elsewhere
  from the new folder, or a link such as `assets/image.png` that a file of the
  new folder now answers, is rewritten so it keeps naming the same file.
  Moving a folder, such as to an archive, no longer rewrites the path links
  its notes make to notes outside it.
- Markdown: clicking a `./` or `../` link whose `..` goes above the vault root,
  such as `[x](../Note.md)` in a note at the root, now opens the root's
  `Note.md`, as Obsidian does, instead of refusing it.
