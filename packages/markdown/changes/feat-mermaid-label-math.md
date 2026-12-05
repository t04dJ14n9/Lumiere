- Added: `graphicsSanitizerOptions` and `sanitizeGraphics` take `allowMathMl`,
  which adds DOMPurify's MathML profile (no `maction` or `annotation-xml`;
  event attributes and unsafe URLs still go, and a `<style>` inside math is
  removed). The diagram renderer passes it for a Mermaid render of an allowed
  vault only, so KaTeX's MathML for `$$...$$` in a label is kept there and
  dropped everywhere else.
- Fixed: with HTML labels on, a `<` or `>` in a `$$...$$` span of a quoted
  Mermaid label reached KaTeX as `&lt;` and failed the whole diagram with a
  parse error. It is now written as KaTeX's `\lt` and `\gt` in the copy of the
  source Mermaid draws. A label with no quotes around the math is not
  rewritten.
- Added: a Mermaid diagram whose source has a `$$...$$` span, in a vault not
  allowed yet, shows a line under it in the error guard's chrome ("Math needs
  HTML labels. Allow them for this vault to draw it.") with the guard's Allow
  button. Allow trusts the vault and draws the diagram again, as the guard's
  Allow does. The new text is translated in zh-cn.
