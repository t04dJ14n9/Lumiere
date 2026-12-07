- Local Graph pane (`lumiere.markdown.localGraph`), the first webview view:
  the active note's neighbourhood, drawn by the graph page with
  `data-surface="sidebar"`. The graph plugin now starts with the window
  instead of the first Lumiere editor; starting only registers the pane, the
  commands and listeners. The neighbourhood walks `resolvedLinks`,
  `unresolvedLinks` and `backlinks` from the focus, so it never reads the
  whole vault, and a vault event redraws only when the index's `paths`,
  `links`, `tags` or `properties` counters moved.
- `lumiere.markdown.graph.openLocal` (Obsidian's `graph:open-local`) reveals
  the pane. `graph.localDepth` defaults to 1, range 1–5 (was 2, 1–3).
- A webview view's ready key (`<viewId>.ready`) is set while a plugin
  provides it, so its title actions can wait for their commands.
- The vault graph panel no longer starts a debounce timer on vault events
  while it is closed.
