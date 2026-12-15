# Backlinks

Shows which notes link to the active note, with the line of each link, and
the notes that mention it by name without a link. The status bar shows how
many notes link to it. This is Obsidian's **Backlinks** core plugin.

## How it works

The view follows the active note, in this editor or the text editor, and says
to open a note when the active tab is neither. The status bar's count shows
only while a Lumiere note is the active tab. Linked
mentions come from the vault index (`vault.backlinks`), which inverts each
note's resolved links; the lines are found by parsing each linking note's
current text. Unlinked mentions are computed only when that section is
expanded: every note that does not already link here is searched for the
note's basename and aliases as whole words, outside links and properties.
The view refreshes after every typing pause, so each note's lines are kept
while its text cannot have changed (its `VaultIndex.revision` is the one
taken before the text was read) and for the same names; a pause reads and
parses only what changed.

## Files

- `host.ts`: the plugin: view, status bar, refresh and the open command.
- `tree.ts`: the view's tree for one note.
- `unlinked-cache.ts`: the unlinked mentions found in each note, kept until its text may have changed.
- Linked/unlinked mention line matching lives in `src/markdown/mentions.ts` (shared with Forward links).
- `manifest.ts`: the view contribution.

## Services, events and settings

- Injects the host services `settings`, `hostCommands`, `views` and `activeEditor`, plus `vaults`. Listens to `vault/resolved`.
- Settings: `lumiere.markdown.plugins.backlinks.enabled`;
  `lumiere.markdown.backlinks.sortOrder` (default `alphabetical`);
  `lumiere.markdown.backlinks.extraContext` (default false).

## Limits and differences from Obsidian

- The view is a section of the Lumiere activity-bar container rather than an
  Obsidian sidebar pane. File lists
  honour Obsidian sortOrder for file name and modified time (title-bar
  cycle), names compared numerically as Obsidian compares them ("Note 2"
  before "Note 10"); created-time sorts are omitted because the vault index stores
  mtime only. "Show more context" matches Obsidian's extraContext (adjacent
  lines; off by default; view title toggle +
  `lumiere.markdown.backlinks.extraContext`).
- Unlinked mentions read every candidate note when expanded, which takes a
  moment in large vaults. Excluded files are skipped, as in Obsidian.
