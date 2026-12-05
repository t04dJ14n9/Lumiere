- Markdown: the note menu's **Copy link to this** is now titled **Copy Link
  for Agents**, to tell it from the new Copy Link for Notes. Its command id
  and its `copyLinkForAgent.target` setting are unchanged, so keybindings and
  settings keep working.
- PDF: the viewer's **Copy link to this** is now titled **Copy Link for
  Agents**, with the same unchanged command id and setting.
- PDF: new **Copy Link for Notes** in the viewer's right-click menu, under
  Copy Link for Agents. It copies the selected text quoted with `>`, then a
  Markdown link a note can follow (`[p. 4](/papers/attention.pdf#page=4)`,
  one per selected page), or just the reading page's link when nothing is
  selected. It only copies, and needs the PDF to be inside a workspace
  folder.
- Markdown: new **Copy Link for Notes** in the note's right-click menu, under
  Copy Link for Agents: the selected lines quoted with `>`, a blank line, then
  a Markdown link that reopens them, `[Note, lines 12-18](/notes/Note.md#L12-L18)`.
  It only copies, also shows with the agent bridge plugin off, and needs the
  note inside a workspace folder.
