- PDF: Saving annotations into a PDF keeps the file's permissions. The new
  bytes are written through a symbolic link to its target, so the link stays,
  and a link to a missing file is refused instead of being replaced.
  A save into a link that leads into a protected folder is refused too.
- PDF: Restoring a PDF's earlier bytes on disk after a save reloads the open
  viewer, and a failed save no longer hides a later change to the same bytes.
- PDF: A load message missing a required part (its number, hash, settings or
  bytes) is refused: the open PDF, its settings and its navigation stay as they
  were, and the error is reported. A malformed optional part is dropped.
- PDF: Saving a large PDF hashes its new bytes once, in slices, so the save
  yields to VS Code while it hashes.
