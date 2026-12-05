- **Side panel controls.** The panel ends in a strip with the status bar's
  eleven controls, in its order, with its icons, labels and tooltips; the page,
  the zoom and the page colours are live, and in a narrow panel the strip wraps
  without overflowing. A press sends only the control's name (`panelControl`,
  checked against a fixed list) and the extension runs that control's command
  on the panel the press came from, so it acts on that PDF even when another
  one is active. The `pageColors` message now carries the setting as well as
  the paper. Shown while the panel is open and `lumiere.pdf.toolbar.mode` is
  not `none`.
