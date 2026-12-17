- Markdown: Vim's `u` no longer takes one round trip per typed character
  after an insert. In Vim's insert mode the first key reaches the document at
  once and the rest follow when you pause for a second, leave insert mode,
  save or undo, and at most 1.5 seconds after the last send, so a text editor beside
  the note sees that typing a moment later.
