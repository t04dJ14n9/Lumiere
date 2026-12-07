- Markdown: a Markdown file restored as the active tab in VS Code's own text
  editor (for example a README, with Markdown opened as text) no longer makes
  Lumiere index the workspace as a vault while VS Code is starting. The vault
  is prepared a few seconds later, or at once when a Lumiere editor opens, so
  it is still warm when you switch the tab to Lumiere. Switching within those
  seconds can wait a little longer for the vault's settings.
- Markdown: turning Obsidian compatibility on while a Lumiere editor is open
  now applies the vault's `.obsidian` settings to that editor.
