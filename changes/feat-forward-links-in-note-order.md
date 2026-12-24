- Markdown: **Unlinked mentions**, in Backlinks and Forward Links, match
  names as Obsidian 1.16 does. A Chinese, Japanese or Korean name of one
  character is found inside running text, `C++` is found before a letter, a
  name that ends in a vowel sign or a combining accent is found before more
  letters, and a name in the text or address of an external link is listed.
- Markdown: **Forward Links** lists one **Links** section in the order the
  note first names each destination, links in properties first, as Obsidian
  1.16 does. Links to notes not created yet are in their place in it, and the
  **Not created yet** section is gone. A link to another heading or block has a
  row of its own that shows it and opens the note there; links within the note
  and Markdown links in properties are listed too.
- Markdown: `vscodian.markdown.outgoingLinks.sortOrder` has a new value,
  `document` (**Order in the note**), now the default, and Unlinked mentions
  follow where each name first appears. The name and time orders are still on
  the view's title button.
- Markdown: in **Forward Links**, a link to a page of a PDF shows the file with
  the page, and the first words of a passage it quotes, where it showed a
  question mark; an embed written as a property value (`"![[picture.png]]"`)
  is no longer listed; and the **Unlinked mentions** header shows how many
  mentions there are once it has been expanded.
- Markdown: **Forward Links** updates when a file is created, deleted or
  renamed, not only after a note is edited.
