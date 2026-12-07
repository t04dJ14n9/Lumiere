- Fixed: the vault parses a note with CRLF line breaks as its LF text and maps
  every offset back into the file's own text, so its footnote definitions and
  references, tables, and block, heading, section and list-item ranges match
  the LF copy's. `SNAPSHOT_VERSION` is 6, so cached notes are parsed again.
