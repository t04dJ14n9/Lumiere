- Markdown: groundwork for the Bookmarks and All Properties panes. Lumiere
  now follows Obsidian's storage and can write Obsidian's own files in a
  vault's `.obsidian` folder (such as `bookmarks.json` and `types.json`), not
  only read them. Each write reads the file again first, keeps every field
  Lumiere does not know, replaces the file in one step, and gives up with a
  message rather than overwrite a change made on disk meanwhile. Nothing
  writes these files yet.
