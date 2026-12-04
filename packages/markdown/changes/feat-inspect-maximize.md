- Added: an open image or diagram inspector gives the note the whole window.
  A webview cannot draw outside its frame, so the inspectors announce open
  and close, and the `commands` plugin closes the side bar, secondary side
  bar and panel and maximizes the editor group. Closing a part is kept only
  if the note grew, because VS Code cannot report which parts are visible,
  and only those are undone on close; the host does it when the note itself
  closes first (Ctrl+W passes through the inspector).
