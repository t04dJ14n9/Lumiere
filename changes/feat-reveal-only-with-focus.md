- Markdown: Source shows at the caret only while the note has the keyboard
  focus, as in Obsidian 1.16: click into a sidebar, the find bar or a table
  cell and the note is drawn whole. Images keep their source at the caret,
  also only with the focus. VS Code's right-click menu counts as leaving the
  note.
- Markdown: A note just opened stays drawn until you click, move the caret or
  type; a jump to a heading, a search hit, Go to Line in a text editor or Go
  Back shows the source there.
- Markdown: Clicking into a note without the focus never flashes the source
  where the caret was before.
- Markdown: A click at the edge of hidden marks puts the caret outside them.
  Selecting a whole bold word or link by dragging or Shift-clicking takes its
  marks too, and a selection that holds none of its text stays clear of them.
- Markdown: The find bar shows a table holding a match as source, and leaves
  images drawn under one. Closing the bar on such a match opens its cell.
- Markdown: A footnote definition shows its `[^1]:` only when the caret is on
  that marker, not anywhere on the line.
- Markdown: A code block with no closing fence keeps its opening fence shown,
  with no language label or Copy button over it.
- Markdown: `<embed>`, `<link>`, `<meta>`, `<object>`, `<script>`, `<style>`
  and `<webview>` stay as source.
- Markdown: A web link keeps its external mark while its source shows, and
  quote text no longer moves sideways when its `>` appears.
- Markdown: Clicking a fold arrow, the change bar or a line number leaves the
  keyboard in the note.
- Markdown: when a note opens with the caret where you left it in a table,
  typing goes on in that cell, not below the table.
