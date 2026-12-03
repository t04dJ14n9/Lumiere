- Fixed: the Cursor Edit-end watcher took any text tab of the note for the
  Edit mirror, so a text tab the reader had in another group kept the Edit
  alive after the mirror closed, and switching to it did not count as leaving.
  It now watches the tab the handoff opened (its claim), as dismiss does. A
  mirror dragged to another group is still left alone: VS Code reports a move
  as separate `opened` and `closed` events, so the new tab cannot be tied to
  the old one without guessing.
