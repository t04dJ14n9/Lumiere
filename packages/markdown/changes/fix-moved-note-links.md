- Markdown: moving a note now updates only the links in it that depend on
  its folder, as Obsidian does: those starting with `./` or `../` that would
  name another file from the new folder. A rooted link (`/folder/Note.md`),
  a link by vault path (`folder/Note.md`) and a link by name keep their text,
  where Lumiere used to rewrite them in the **New link format** and drop the
  leading `/`. Moving a folder, such as to an archive, no longer rewrites the
  path links its notes make to notes outside it.
