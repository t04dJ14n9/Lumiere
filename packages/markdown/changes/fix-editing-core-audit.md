- Add property and Add alias on a note whose properties are not valid YAML now
  show an error message, also in Source mode and with the Properties sheet
  hidden, instead of only writing to the log.
- An edit below the Properties no longer parses their YAML again for the note's
  `cssclasses`; renumbering a long ordered list after a paste reads the list
  once; clicking a task checkbox no longer copies the whole note; the find bar
  recounts matches once typing pauses; the sync status is rewritten only when
  it changes; the list, blockquote, code block, checklist, Insert Callout and
  Follow Link commands reuse the note's parse instead of parsing it again.
- A rendered block whose processing fails now releases what it had started, and
  one failing cleanup no longer stops the others from running.
