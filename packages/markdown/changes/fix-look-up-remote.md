- Fixed: Look Up in a note's right-click menu did nothing in a remote window
  (Remote SSH, a dev container), because the extension host there is not
  macOS even when the note is drawn on a Mac. The webview now says whether it
  runs on macOS (a required `mac` field of the `lookUp` request), and the host
  opens the Dictionary app when the note, or the host, is on macOS.
