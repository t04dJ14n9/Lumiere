- PDF: Closed editors release annotation listeners. Outline and text reads can
  recover after a temporary failure, and backlinks pick up newly added workspace
  folders and respect file exclusions when notes change.
- PDF: Large-file hashing yields to other extension work. Expand All and the
  outline picker do less work, as do annotation lists and multi-line quotes.
- PDF: Protected-folder checks follow directory links and protect a folder
  opened directly. Annotation saves during a reload of different bytes go to the
  original PDF's sidecar, and oversized sidecar saves report an error.
- PDF: Region snapshots follow page rotation. Selecting unreadable text clears
  the previous region from agent handoffs.
