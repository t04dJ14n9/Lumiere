- PDF: Every message the extension sends the viewer, and every one the viewer
  sends the extension, is checked once where it arrives, not only the load.
  A message that is not well-formed leaves the viewer's state as it was: the
  viewer reports it once per kind of message, and the extension logs the kind
  (never what it held) to the Lumiere output channel.
