- Markdown: a **Local Graph** pane in the Lumiere side bar draws the note in
  front and its neighbours, as Obsidian's local graph does, and follows you
  from note to note. Its **Filters** are Obsidian's: search, Tags,
  Attachments, Existing files only, Orphans, a Depth slider from 1 to 5, and
  Incoming, Outgoing and Neighbor links. It starts collapsed; **Open Local
  Graph** shows it, and its title bar opens the whole Vault Graph. Clicking a
  note opens it. The pane works with no Lumiere editor open, does nothing
  while collapsed, and typing prose does not redraw it.
- Markdown: local graph depth now starts at 1 and goes up to 5, as in
  Obsidian (`lumiere.markdown.graph.localDepth`, which was 2, up to 3). The
  Vault Graph panel's local mode uses the same range.
- Markdown: the graph reads like Obsidian's. Dots grow with their links,
  names sit under them and fade in as you zoom, edges are thin and have no
  arrows, and hovering a note dims everything but its neighbours. A local
  graph settles into one round neighbourhood around the open note instead
  of clumps, in the Local Graph pane and the Vault Graph panel alike.
