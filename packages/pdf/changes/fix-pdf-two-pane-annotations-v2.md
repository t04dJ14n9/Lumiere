- **Two panes of one PDF keep the same idea of a mark they both had.** The
  host took a pane's last save as that pane's base for merging, but the
  viewer moved its own base only when another pane's save reached it, so a
  mark saved in pane 1 and deleted in pane 2 stayed on in pane 1, and a note
  changed in pane 2 was written back to its old text by pane 1's next save.
  `annotationStoreSave` now carries the viewer's number for the save (a
  required `save`), and the host answers each save, exactly once, with
  `annotationStoreSaved` naming it and saying whether it was kept (also one
  that added nothing) or not (it failed, or was refused). The viewer takes
  exactly what a kept save sent as its base, in turn with the other panes'
  files it shows, not the file as the host wrote it, which can hold marks of
  other panes it never showed; either answer drops what it kept of that save,
  and nothing else it keeps is dropped before its own answer, however slow the
  disk.
