- Markdown: a note whose first line is `---` but has no closing `---` or
  `...` line no longer looks blank in Live Preview. The opener was taken for
  YAML up to the end of the note, so Properties hid the whole note behind an
  empty sheet. It is now an ordinary rule, and the note shows as written;
  typing the closing line turns the top into Properties at once, and
  deleting it turns it back.
- Markdown: a `---` closer followed by a no-break space no longer blanks the
  note, and notes that open with an unclosed `---` get their headings and
  links in the vault index once Lumiere has indexed the vault again.
- Markdown: a properties header longer than 64 KiB is now shown as ordinary
  Markdown, and typing in a long note that opens with an unclosed `---` stays
  fast.
