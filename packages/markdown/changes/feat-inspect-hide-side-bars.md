- Added: Inspect views (a Mermaid diagram's or an image's dialog, and the
  Vault Graph) close VS Code's side bars and panel while they are open and
  open the ones that were open again when they finish. The new core plugin
  `inspectLayout` measures the view to tell which parts were open (a
  panel at the bottom changes its height, one at the side its width), keeps
  one record for every open view, and without an answer from the webview
  reopens all three parts. Zen Mode is not used. Known limit: a note in a
  separate window cannot be measured, so the main window's parts stay closed.
