- Markdown: while a diagram or image is open in its Inspect dialog, or the
  Vault Graph is open, VS Code's primary side bar, secondary side bar and
  panel are closed, so the view has the window's width and height. When the
  view closes, by any route, the parts that were open come back and the
  editor keeps the focus. Which parts were open is read from how the view's
  size changes, since VS Code does not say; two views open at once share one
  record. A note in a separate window cannot be measured: the main window's
  parts close and stay closed there. There is no setting.
