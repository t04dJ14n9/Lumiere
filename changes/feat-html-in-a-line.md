- Markdown: HTML written inside a line is drawn in Live Preview, not shown as
  tags: `<br>` breaks the line, `<img>` shows the picture, and `<a>`, `<abbr>`,
  `<ruby>`, `<details>`, `<video>` and the rest look and work as in an HTML
  block. The source shows at the caret or on a click.
- Markdown: A text tag such as `<span>` or `<kbd>` with more than text styling
  (`title`, `class`, `id`, a font size) is drawn as one object, so that the
  attribute works; its Markdown is then read as written.
- Markdown: A click on an `<a>` link written in a line shows its source;
  Ctrl/Cmd+click opens it, and so does Enter when it has the focus.
- Markdown: A double click or a drag on an element drawn in a line selects its
  text, and Copy takes it. A link, field, `<summary>` or player in it keeps its
  own keys and clipboard, leaving the note alone.
- Markdown: Nothing inside an HTML element pairs with anything outside it:
  `Ann<sup>*</sup>, Bob<sup>*</sup>` shows two asterisks instead of italics, and
  the same holds for code, `_`, `~~`, `==`, `%%` and `$`.
- Markdown: An element at the start or end of a link's text, such as a badge
  `<img>`, is part of the link; so is a picture or a formula there.
- Markdown: Up and Down enter an HTML block, or a block element written on its
  own line, at the caret's column.
- Markdown: `<mark>` is plain yellow with black text, not the find-match colour.
- Markdown: An `aria-label` in HTML shows as hover text.
- Markdown: A `<video>` or `<audio>` without `controls` shows its source on a
  click.
