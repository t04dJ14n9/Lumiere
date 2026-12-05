- Fixed: Mermaid dropped a quoted label's `<h_t, k_t>` as an unknown HTML tag,
  with HTML labels on or off, and, before Allow, a lone `>` (`k >= 1` read
  `k = 1`). The diagram's source, never the note, now has the `<` and `>`
  inside double-quoted strings written as Mermaid's entity codes `#lt;` and
  `#gt;` before it is drawn, except in HTML tags (`<br/>`, `<b>`, `<a>`,
  `<img>`, `<div>`, lists, tables...) and `$$...$$` spans. Comments, front
  matter, `accTitle:` and `accDescr:` and everything outside quotes are left
  alone. Only the diagram types measured to draw the codes are rewritten;
  sankey, which fails to parse them, and the types not measured keep
  Mermaid's own reading.
