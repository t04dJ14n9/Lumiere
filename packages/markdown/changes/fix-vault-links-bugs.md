- Wikilinks can resolve a dotted note name by a trailing part of its path.
  Exact files, existing suffix matches and configured folder notes keep their
  resolution order.
- Renaming a file to a name containing `#`, `|`, `]]` or ending in `]`
  converts affected wikilinks to Markdown when needed. The destination follows
  the link-format setting, includes the file's extension and preserves embed
  parameters. Interior `^` and `[[` stay in wikilinks.
- Markdown links in properties follow renames. Literal examples in YAML code
  spans stay intact.
- Quick Switcher, link suggestions, Unlinked mentions in both links views and
  the template picker recognize `.MD` and `.markdown` notes. Quick Switcher
  suppresses Create for existing dotted note names. Long extensions remain
  visible and searchable in Quick Switcher and link suggestions.
- Backlinks discards stale lookup and scan results after changing or closing
  the active note. Unlinked mentions skips a note that fails to read.
- Vault-wide block suggestions skip failed reads and can retry them on the
  next query.
- Graph completeness uses the vault's partial flag. Complete listings with
  many attachments stay ready, and truncated walks show the partial notice.
- Case-insensitive file lookup still finds a surviving case variant after its
  sibling is deleted.
