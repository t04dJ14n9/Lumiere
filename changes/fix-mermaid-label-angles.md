- Markdown: a `<` or `>` typed inside a double-quoted Mermaid label now shows
  as typed, in flowcharts, sequence, class, state, ER and most other
  diagrams. Before, `"sigma(<h_t, k_t>/sqrt(d))"` lost the `<h_t, k_t>` (it
  was taken for an HTML tag) and, until Allow, `"k >= 1"` read `k = 1`. HTML
  tags such as `<br/>`, `<b>` and `<a href='...'>` still work, and the note
  itself is not changed.
