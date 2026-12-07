- Fixed: a new block ID's place (`at` and `before` in `blockId`) is in the
  editor's offsets, where a CRLF line break counts once, as the editor and
  `hostDocuments.apply` take it. It was in the file's offsets, so in a CRLF
  note the ID landed one character late per line above the block.
