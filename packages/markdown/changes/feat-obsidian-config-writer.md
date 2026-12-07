- Groundwork: the `obsidianCompat` plugin publishes `obsidianConfigFiles`,
  which reads, watches and safely updates a vault's Obsidian config files
  (`bookmarks.json` joins `types.json`, `app.json` and `templates.json`).
  An update re-reads the file, applies the change to that fresh copy with
  unknown fields kept, writes a temporary file in the config folder and
  renames it over the original; if the file changed on disk meanwhile it
  tries once more, then fails with a localized message. Updates to one file
  are serialized, paths stay inside the config folder (no symbolic link out
  of it), and the folder is created only when the caller asks. No feature
  uses it yet; property types are still not written.
