# Obsidian Live Preview layout, measured

Measured on 2026-10-17 in real Obsidian (default theme and settings, 16px
text) in a throwaway vault and profile, never the owner's, by reading the
computed styles and text positions of the same note in Obsidian and in
VSCodian's editor (the browser harness). Sizes are matched, not Obsidian's
CSS: VSCodian's stylesheets are its own. Positions are relative to a
paragraph's text.

| What | Obsidian | VSCodian |
| --- | --- | --- |
| Space above a heading | one body-text size (16px; 20px at 20px), none below; none either one empty line after a heading or inside a quote (read in Obsidian 1.16.2) | same (`markdown.css`) |
| List item line | 26px: 0.075em above and below | same |
| Heading in a list item | only its text is large; bullet and indent as its neighbours (read in Obsidian 1.16.2) | same (`md-list-heading`) |
| List level | 2.25em (36px) | same (`--list-indent`) |
| Bullet text | 23px in (1.25em + 3px), the bullet 12px in | same |
| Numbered text | 30px in (1.5em + 6px) for any number | same |
| Task text | 27px in (1.75em − 1px); a 16px box, 4px corners | same |
| Indented continuation line of an item | text under the item's text (1px off); deeper indentation further in; an unindented (lazy) line at the margin, not a list line (measured on 1.14.4, 2026-10-18) | same; the spaces up to the item's text are hidden |
| Quote text | 14px in per level, a 2px bar | same |
| Lazy quote continuation (no leading `>` on the next non-blank line) | quote bar through both lines (CommonMark; measured on 1.14.4) | same (`md-quote` on every Blockquote line) |
| Code | 0.875em (14px), lines 21px, 20px at the sides, 8px corners (read in Obsidian 1.16.2) | same (`--code-size`, `markdown.css`) |
| Code language label | 12px, in the corner | same |
| Display math | 16px above and below the formula | same |
| Callout | 16px padding, 8px corners, title 1.3 lines, a 16px icon 8px from it, the body under the title's text (24px in) and 8px below it (read in Obsidian 1.16.2) | same |
| Rendered paragraphs and lists (callouts, embeds, hover preview) | a text size above and below, none on nested lists; items 0.075em above and below, 36px per nested level; a heading 2.5 text sizes below a paragraph, list, table or code (read in Obsidian 1.16.2) | same (`markdown.css`) |
| Table cell | 4px by 8px padding, 1.3 lines | same |
| Block widget | no space of its own around it | same |

Differences that remain:

- Tables: Obsidian hangs the table's handle strip in the margin, so the table
  lines up with the text; VSCodian's table sits 16px in, because there its
  row grips would fall under the line-number gutter.
- Inline math can make its line 1–2px taller than Obsidian's.
- CodeMirror pads every line 2px at the start; all text sits 2px right of
  Obsidian's.
- An empty line after a footnote definition is a normal line (Obsidian sets
  it in the footnote's smaller size).
- A continuation line indented exactly to a nested item's text starts under
  that text; Obsidian places it by its number of spaces alone (4 spaces: 13px
  right of a level-2 item's text), and it has no item spacing above or below.
