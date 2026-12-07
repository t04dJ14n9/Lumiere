- Fixed: an opening `---` on the first line with no closing `---` or `...`
  line was parsed as one `Frontmatter` node to the end of the note, so Live
  Preview's Properties replaced the whole note with an empty sheet. The
  dialect now reads ahead for the closing line before it consumes any, so an
  unclosed opener falls through to ordinary Markdown (a rule, or the underline
  of a Setext heading) and the note's blocks parse as usual. CodeMirror's
  incremental parse no longer reuses the old blocks under such an opener, so
  a closing line added further down makes frontmatter at once. The Toggle Fold
  Properties command is unchanged.
