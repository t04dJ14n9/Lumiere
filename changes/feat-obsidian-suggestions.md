- Markdown: Enter after typing a tag that other notes use, such as `#work`, now
  keeps it instead of replacing it with a longer one such as `#workout`. The
  `[[` list keeps a missing note that other notes link, too.
- Markdown: Enter on a tag adds a space after it on every line, not only on the
  note's last one, so the next word no longer joins the tag.
- Markdown: a `[[` list with no match shows "No match found", and Enter
  finishes the link with the typed text instead of breaking the line.
- Markdown: deleting in a link or tag being typed opens its list again.
- Markdown: picking a note or file (not an image) whose link needs folders
  adds its name as display text (`[[a/Meeting|Meeting]]`).
- Markdown: in a `[[` list, `#` takes the highlighted note or heading and `^`
  the note, and lists what is inside; `[[Note#One#Sub` finds nested headings.
- Markdown: right after `[[` no suggestion is selected, so Enter does nothing
  until you type or press an arrow key.
- Markdown: after `|` in a link the note's aliases are offered as display text.
- Markdown: Tab on a nested tag completes one level at a time.
- Markdown: Shift+Enter in a `[[` list finishes the link with the text as typed.
