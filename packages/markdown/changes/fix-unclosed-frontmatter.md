- Fixed: an opening `---` on the first line with no closing `---` or `...`
  line was parsed as one `Frontmatter` node to the end of the note, so Live
  Preview's Properties replaced the whole note with an empty sheet. The
  dialect now reads ahead for the closing line before it consumes any, so an
  unclosed opener falls through to ordinary Markdown (a rule, or the underline
  of a Setext heading) and the note's blocks parse as usual. CodeMirror's
  incremental parse no longer reuses the old blocks under such an opener, so
  a closing line added further down makes frontmatter at once. The Toggle Fold
  Properties command is unchanged.
- Fixed: a closing `---` or `...` line followed by a no-break space (or any
  character other than spaces and tabs) no longer closes the header for the
  editor's parser while the Properties sheet ignores it, which left the note
  blank, and the Properties caret guard no longer holds the caret out of the
  text of such a note. All of them now read the same closing line. An unclosed
  `---` after a byte order mark is a rule, as it is without one. The vault
  index parses notes that open with an unclosed `---` again once after the
  upgrade, so their headings and links count.
- Changed: a header counts only when its closing `---` or `...` line ends
  within the first 64 KiB of the note; a longer header is shown as Markdown.
  The editor's parser, Properties, the vault index, HTML export and the caret
  guard all keep that one limit, so none of them can disagree about a note,
  and typing in a long note that opens with an unclosed `---` reads no more
  than those 64 KiB. The writers that find a note's header (Properties edits,
  template insert, merge) see no header for one past that limit.
