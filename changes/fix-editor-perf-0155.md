- Markdown: A change made outside the editor to a long note (an agent, a
  formatter, a git checkout) is applied in one pass. A rewrite of 4,000 tasks
  took about 3.3 s on the extension host and now takes a few milliseconds.
- Markdown: The sync log between a note's editor panels drops each revision
  once every panel has applied it, so a long editing session no longer keeps
  every discarded paste or rewrite in memory. Undo keeps grouping the newest
  500 steps.
- Markdown: Save no longer waits past its budget for an edit the host is still
  applying. A native save goes on without that edit; an explicit Save or Undo
  reports that the edit is not synced yet.
