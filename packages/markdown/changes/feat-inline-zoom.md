- Added: a Mermaid diagram or an image in Live Preview zooms in place from
  25 % to 400 %: `−`, the zoom (click it to reset), `+` and Fit join
  Inspect, and Ctrl or Cmd with the wheel zooms under the pointer. The zoom
  changes the layout width, is kept in the webview for the session only (it
  belongs to the diagram's source or the image's link and written size, so editing a
  diagram's source starts it at the default again), and is never written to
  the file. `lumiere.markdown.diagrams.zoom` sets the zoom diagrams start
  at, applied immediately; images start at 100 %. The selected image's
  `+`, `-` and `0` keys still resize its source. An image zooms from the
  width it shows (including `![alt|120](a.png)` of a smaller picture) and
  keeps that width when the widget is drawn again, and the bar wraps inside
  a narrow image instead of being cut off and stays whole when the image is
  zoomed out.
