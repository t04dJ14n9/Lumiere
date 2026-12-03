- Fixed: Ctrl/Cmd+C on text selected in a rendered Mermaid diagram copied
  the editor's own, older selection when it held one, and cleared the
  diagram's. CodeMirror never sees a selection inside a rendered block, so
  Copy now takes the browser's selection when both its ends lie in one block,
  and still leaves an empty selection to Vim's Ctrl+C.
