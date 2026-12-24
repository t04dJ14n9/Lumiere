- Markdown: Backspace right after a list, task, quote, callout, heading,
  footnote or link definition marker now deletes one character, as in Obsidian,
  instead of removing the marker or moving a nested item out. Shift+Tab moves
  an item out, and word delete removes a bullet.
- Markdown: an ordered list is numbered past a line of text written right under
  an item, and keeps its first number when the first item loses its marker.
- Markdown: Shift+Tab on a one-level quote or callout line now does nothing. On
  deeper quotes it removes one level, from a callout's title too. Tab and
  Shift+Tab add or remove one `>` and leave the others as written.
- Markdown: with several carets or a selection, Tab and Shift+Tab move every
  list item with its sub-items, not only the cursor's, and Tab leaves the
  sub-items below a selection where they are. With Smart lists off each selected
  line moves alone, and no list is renumbered.
- Markdown: Tab and Shift+Tab indent a list in a quote with tabs after the `>`
  when Indent using tabs is on.
- Markdown: Enter with several carets continues the list, task or quote at
  every caret, or breaks every line plainly.
- Markdown: Tab on many items of a very long ordered list no longer stalls for
  a minute while the list is renumbered.
- Markdown: an item indented by less than a tab or four spaces counts as beside
  the one above, so Tab indents it and leaves it where it is when the item above
  moves. Shift+Tab takes a step from each line of an item by itself.
- Markdown: Tab on a quoted line that is not a list item, as in quoted code,
  indents it after the `>`, and Tab on a callout's title nests it like any
  quote line.
- Markdown: when an item leaves the middle of an ordered list, the items cut off
  below it start at the list's first number.
