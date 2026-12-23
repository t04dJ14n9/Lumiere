- Markdown: Autosave no longer runs format-on-save, trim-trailing-whitespace
  or code actions on the note in the active tab, so a pause while typing leaves
  the line as typed. Save still runs them.
- Markdown: In Cursor, Chat and Edit take a multi-line selection in a note with
  CRLF line endings instead of saying the note changed.
- Markdown: With the rendered diff editor, a comparison that is already open is
  revealed instead of opened in another tab.
- Markdown: Saving other files in a large repository no longer rewrites the
  vault's cached file list each time, and typing in a note rewrites it at most
  every 30 seconds instead of every 2.
- Markdown: Opening the same file over the same note asks to attach it only
  once per window.
- Markdown: The rendered diff no longer shows `<ins>` and `<del>` tags inside
  code blocks in callouts or tab-indented lists.
- Markdown: Closing a window now finishes every cleanup when one of them fails.
- Markdown: A folder's own `scratch.folder`, `marp.open` and
  `gitDiffEditor.diffEditor` settings now apply in a multi-root workspace.
