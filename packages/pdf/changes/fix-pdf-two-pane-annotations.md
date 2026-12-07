- **Two panes of one PDF keep the same idea of a mark they both had.** The
  host took a pane's last save as that pane's base for merging, but the
  viewer moved its own base only when another pane's save reached it, so a
  mark saved in pane 1 and deleted in pane 2 stayed on in pane 1, and a note
  changed in pane 2 was written back to its old text by pane 1's next save.
  `annotationStoreSave` now carries the viewer's number for the save (a
  required `save`), and the host answers a save it kept, also one that added
  nothing, with `annotationStoreSaved` naming it; never for one that failed.
  The viewer then takes exactly what it sent under that number as its base,
  in turn with the other panes' files it shows, not the file as the host
  wrote it, which can hold marks of other panes it never showed. Both sides
  take a shown file the same way, `mergeAnnotationFile(file, base when it was
  sent, base now)`: the file with the pane's own saves since put back, so a
  note both panes changed no longer leaves the host with the other pane's
  note as the base. A mark deleted here is no longer imported again from a
  file that still has it.
