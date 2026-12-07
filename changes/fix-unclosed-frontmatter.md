- Markdown: a note whose first line is `---` but has no closing `---` or
  `...` line no longer looks blank in Live Preview. The opener was taken for
  YAML up to the end of the note, so Properties hid the whole note behind an
  empty sheet. It is now an ordinary rule, and the note shows as written;
  typing the closing line turns the top into Properties at once, and
  deleting it turns it back.
- Markdown: a `---` closer followed by a no-break space now closes the
  properties header everywhere, as the editor always read it, so such a note
  neither goes blank nor locks the caret; notes that open with an unclosed
  `---`, or close their header that way, get their headings, links and
  properties in the vault index once Lumiere has indexed the vault again.
- Markdown: Toggle Marp keeps the closing fence on its own line, including in
  an empty header, and preserves aliases and tags in ordinary `...` headers.
- Markdown: a lone carriage return after the closing fence ends Properties and
  leaves the following Markdown editable.
- Markdown: a Marp deck with a no-break space after its `...` fence and a
  later slide separator opens in the text editor and toggles off in place.
  The vault keeps aliases and tags when a lone carriage return or Unicode
  line or paragraph separator borders the closing fence. Typing below
  Properties stays responsive with large values in keys such as `---description`.
