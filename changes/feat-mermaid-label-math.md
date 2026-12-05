- Markdown: `$$...$$` math in a Mermaid label now draws once the vault is
  allowed, in flowcharts, sequence, class, state and mind map diagrams. Before,
  the sanitizer dropped the math and left an empty label. A `<` or `>` inside
  the math, as in `"$$a < b$$"`, no longer fails the whole diagram right after
  Allow.
- Markdown: a Mermaid diagram with `$$...$$` math, in a vault that has not been
  allowed yet, is drawn as before and now says so under the diagram: "Math
  needs HTML labels", with an Allow button like the error guard's. Allow draws
  the diagram again with its math. Diagrams without math look as they did.
