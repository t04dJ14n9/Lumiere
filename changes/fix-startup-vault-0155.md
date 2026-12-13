# Unreleased changes

- Markdown: Lumiere no longer starts with every workspace that holds a
  Markdown file. It starts when a Markdown file opens, from Find in Files or
  Quick Open as well, so a cold click still opens the match in Lumiere.
- Markdown: A Markdown tab warms up its vault only when the note's folder has
  a root marker (`.obsidian` by default). A note in a folder without one is
  indexed when a Lumiere panel opens it, not at startup, so the workspace
  folder is no longer scanned for it.
- Markdown: The editor settings in a vault's `app.json` (tabs, strict line
  breaks, right-to-left layout, folding of headings and indented blocks, and
  auto pair) now apply to that vault. A value set in VS Code still wins.
- PDF: A burst of file-watcher events for Markdown notes reads at most 40
  notes at a time, instead of one read per event, while the PDF backlink
  index is being built.
