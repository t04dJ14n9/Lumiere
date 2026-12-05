- Markdown: `$$...$$` math in a Mermaid label now draws once the vault is
  allowed, in flowcharts, sequence, class, state and mind map diagrams. Before,
  the sanitizer dropped the math and left an empty label. A `<` or `>` inside
  the math, as in `"$$a < b$$"`, no longer fails the whole diagram right after
  Allow.
