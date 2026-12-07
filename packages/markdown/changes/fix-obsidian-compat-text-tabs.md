- Fixed: the `obsidianCompat` plugin prepared the vault of the active tab at
  activation, and `activeEditor.note()` also reports a plain text tab, so a
  README restored in VS Code's own text editor started the parser worker and a
  `VaultIndexer` over the workspace at VS Code startup with no Lumiere editor
  open. The plugin now starts one timer (`WARM_UP_DELAY_MS`, 3 s) when it
  starts; when it fires it prepares the note that was active at start and the
  one active then (once each) and follows tab changes from then on. The timer is cancelled with the plugin. This defers the
  indexing out of startup; it does not stop it in a window with no Lumiere
  editor. `editor/opened`, `vault/resolved` and vaults already open still
  prepare at once.
- Fixed: starting `obsidianCompat` with a setting while a Lumiere panel is
  open now prepares that panel's note, so its Obsidian settings apply.
