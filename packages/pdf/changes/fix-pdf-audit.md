- PDF: Closed editors release annotation listeners. Outline and text reads can
  recover after a temporary failure, and backlinks follow workspace folder additions
  and removals. Changed notes respect file exclusions, and deleted notes lose
  their backlinks.
- PDF: Large-file hashing yields to other extension work. Expand All and the
  outline picker do less work, as do annotation lists and multi-line quotes.
- PDF: Protected-folder checks recognize aliases of directories listed
  relative to the workspace folder. Annotation saves during a reload of
  different bytes go to the original PDF's sidecar, and oversized sidecar
  saves report an error.
- PDF: Region snapshots follow page rotation. Selecting unreadable text clears
  the previous region from agent handoffs.
