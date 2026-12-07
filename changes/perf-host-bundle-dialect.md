- Markdown: the extension host no longer bundles CodeMirror's view and
  language packages, which only the editor needs. Every window loaded them at
  activation through one stray import; the production host bundle is 16%
  smaller, 1,052,820 to 886,556 bytes. The build now fails if they come back.
