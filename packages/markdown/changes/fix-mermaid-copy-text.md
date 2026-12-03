- Fixed: Ctrl/Cmd+C on text selected in a rendered Mermaid diagram copied
  the editor's own, older selection when it held one, and cleared the
  diagram's. Ctrl/Cmd+X cut that older selection, removing text the reader
  was not looking at. CodeMirror never sees a selection inside a rendered
  block, so Copy now takes the browser's selection when both its ends lie in
  one block, and Cut copies it and removes nothing. An empty selection is
  still left to Vim's Ctrl+C and Ctrl+X.
