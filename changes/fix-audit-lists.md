- Markdown: editing next to numbered lines in code blocks, math, frontmatter,
  comments and HTML blocks no longer renumbers them. An HTML block runs to the
  next blank line, so a list right under a line such as `<br>` keeps its numbers.
- Markdown: with only a caret, Tab and Shift+Tab move a list item with
  everything nested in it, also past blank lines.
- Markdown: Shift+Tab on a top-level list item changes nothing, instead of
  moving its children out a level.
- Markdown: Enter at the very start of a heading adds the line above it, and on
  a `#` line in a code block, frontmatter, math or a comment only breaks the line.
- Markdown: Vim's `o` and `O` no longer remove the marker of an empty list item
  or quoted line.
- Markdown: Enter in a quote, math block or table inside a list item no longer
  inserts a bullet into it.
- Markdown: Enter on a lone `- ` or `> ` inside code, math or a comment only
  breaks the line.
- Markdown: Enter inside a multi-line HTML comment adds a line within it.
- Markdown: Enter in the first lines of a paragraph that has `---` or `===`
  right under it breaks the line there, instead of moving the rest of the line
  below the rule.
