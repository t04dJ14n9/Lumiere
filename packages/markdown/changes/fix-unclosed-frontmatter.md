- Fixed: an opening `---` on the first line with no closing `---` or `...`
  line was parsed as one `Frontmatter` node to the end of the note, so Live
  Preview's Properties replaced the whole note with an empty sheet. The
  dialect now reads ahead for the closing line before it consumes any, so an
  unclosed opener falls through to ordinary Markdown (a rule, or the underline
  of a Setext heading) and the note's blocks parse as usual. After an edit
  under an opening `---`, CodeMirror's incremental parse parses the first
  block again unless it is a closed header, so a closing line added further
  down makes frontmatter at once. The Toggle Fold Properties command is
  unchanged.
- Fixed: a closing `---` or `...` line followed by a no-break space (or any
  other blank) closed the header for the editor's parser but not for the
  Properties sheet, which left the note blank and the caret locked. The parser,
  the sheet, the vault index and the caret guard now read the same closing
  line: the fence and any blanks, so a no-break space closes the header, as the
  parser always read it, and its Properties show. An unclosed `---` after a
  byte order mark is a rule, as it is without one. The vault index parses
  notes that open with an unclosed `---`, or a header closed by a no-break
  space, again once after the upgrade, so their headings, links and
  properties count.
- Fixed: Toggle Marp wrote `marp: true---` on one line when `marp:` was the
  last property of the header, which broke the closing fence (it also dropped a
  carriage return and the blank lines after the flag). It now replaces only the
  flag. A header closed with `...` is no Marp header, as detection already
  took it, so the toggle adds a `---` header with the flag instead of writing
  it where the deck would stay off.
