- File Properties view (`lumiere.markdown.fileProperties`, command
  `lumiere.markdown.properties.showFile`): the inline Properties sheet in a
  side bar webview view for the active note, loaded from its own
  `fileProperties.js` (no CodeMirror; the build checks it) only when the view
  is shown. Edits are acknowledged one at a time and applied only if the
  frontmatter still reads what the view showed; a refused edit's text goes
  back in its input. A save of the note commits the view's drafts first.
  Body typing sends the view nothing.
- The Properties sheet's list disclosure no longer imports CodeMirror: the
  editor measures through `PropertyContext.measure`.
