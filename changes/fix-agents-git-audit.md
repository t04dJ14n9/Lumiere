- Markdown extensions can read the bridge envelope. Copy and Send IDE Context
  retry a stale selection once and preserve the clipboard if the selection
  disappears. Send stops if the plugin shuts down during capture, agent
  discovery or target selection.
- PDF stops a pending Send IDE Context if the plugin stops during agent discovery.
- Markdown rendered Git diffs group edits over 250 ms. An edit during a
  refresh triggers an immediate reread and only the current diff is shown.
  Git blame cancels obsolete requests and reuses commit messages.
