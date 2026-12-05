- The note menu's **Copy link to this** is now titled **Copy Link for
  Agents**, to tell it from the new Copy Link for Notes. Its command id and
  its `copyLinkForAgent.target` setting are unchanged.
- New **Copy Link for Notes** in the note's right-click menu, under Copy Link
  for Agents: the selected lines quoted with `>`, a blank line, then a
  Markdown link that reopens them, `[Note, lines 12-18](/notes/Note.md#L12-L18)`
  (`[Note, line 12](…#L12)` for one line). It only copies (no agent chat, no
  setting), also shows with the agent bridge plugin off, asks to save as Copy
  Link for Agents does, and needs the note inside a workspace folder.
