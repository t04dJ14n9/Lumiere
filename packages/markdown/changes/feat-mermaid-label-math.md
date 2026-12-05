- Added: allowed Mermaid renders keep KaTeX MathML in labels. The sanitizer
  strips event handlers, unsafe URLs, `maction`, `annotation-xml`, and style
  elements and attributes inside math. Other renders still drop MathML.
- Fixed: quoted math comparisons on Mermaid paths that sanitize TeX before
  typesetting use `\lt` and `\gt` in the render copy. Before Allow, math spans
  keep their source spelling. Unquoted labels on affected paths need explicit
  TeX commands or quotes around the label. In TeX text mode, use `\textless`
  and `\textgreater`.
- Added: diagrams with label math offer Allow while HTML labels are disabled.
