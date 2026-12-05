- The viewer's **Copy link to this** is now titled **Copy Link for Agents**,
  to tell it from the new Copy Link for Notes. Its command id and its
  `copyLinkForAgent.target` setting are unchanged.
- **Copy Link for Notes** in the viewer's right-click menu, under Copy Link
  for Agents: the selected text quoted with `>`, a blank line, then a
  Markdown link a note can follow, `[p. 4](/papers/attention.pdf#page=4)`,
  one per selected page (with `&viewrect=…` for a region when regions are
  enabled). With nothing selected it copies the reading page's link. It
  only copies (no agent chat, no setting), and needs the PDF inside a
  workspace folder: a note cannot open a PDF outside its own.
