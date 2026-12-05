- **macOS Look Up in a remote window.** In Remote SSH or a dev container
  the extension host is not macOS even when the viewer is drawn on a Mac, so
  the hard press and the right-click Look Up did nothing there. Each viewer
  page now says whether it runs on macOS (a required boolean `mac` on its
  `ready` message), and Look Up is on for that viewer when the setting is on
  and the viewer, or the extension host, is on macOS. The extension still
  builds the `dict://` URL from a checked word and hands it to
  `vscode.env.openExternal`, which VS Code runs on the Mac.
