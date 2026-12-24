# Forward links

Shows what the active note links to, in the order the note says it, notes not
created yet among them, and (when expanded) other notes mentioned by name
without a link. This is Obsidian's **Outgoing links** core plugin, named
**Forward Links** here to pair with Backlinks.

## How it works

The view follows the active note, in this editor or the text editor, and says
to open a note when the active tab is neither. It reads the note's parsed links
from the vault index (no file), and refreshes when indexing settles and when a
file is created, deleted or renamed.

**Links** has one row for each destination and `#…` part, in the order they
first appear: links in properties first (a value counts when it is wholly one
wikilink or Markdown link, not an embed), then the text's links and embeds, those in
footnotes, callouts and `%% comments %%` included. The count is the number of
rows. A row shows:

| Destination | Icon | Label | Second text |
| --- | --- | --- | --- |
| A file | link | the path as the link writes it | its folder |
| A page of a PDF | link | the path as written | the page, and the first words of a passage quoted on it, as Backlinks writes them |
| A heading found | text size | the heading as its note writes it | the path as written |
| A block found | list | the block id | the path as written |
| A `#…` not found | question mark | the `#…` part | the path as written |
| A missing file | new file | the path as written, without `.md` | |

The second text of a heading, block or `#…` row is empty for `[[#…]]`. The
tooltip, which a screen reader reads, is the file's full path with the `#…`
part, or the missing name, and says when the file is not created or the part
not found. A click opens the file at the heading, block or PDF page, and
creates a missing note. Any other `#…` part of a file that is not a note shows
as not found (a passage with no page among them, which a click would not go
to), as does every one where VSCodian PDF's link reader is absent.

Unlinked mentions scan the active note's text for other notes' basenames and
aliases, those of notes already linked included (same matcher as Backlinks),
only when that section expands; its header then shows the number of mentions.
**Show More Context** (title toggle) surrounds
each unlinked match with the previous and next source lines.

## Files

- `host.ts`: the plugin: view, refresh, open, and create-unresolved commands.
- `links.ts`: the destinations a note links to, in order.
- `tree.ts`: the view's tree for one note.
- What a PDF row says of its link: `src/shared/pdf-link-fragments.ts` (shared
  with Backlinks).
- Unlinked mention matching: `src/markdown/mentions.ts` (shared with Backlinks).
- `manifest.ts`: the view contribution.

## Services, events and settings

- Injects the host services `settings`, `hostCommands`, `views`, `activeEditor`
  and `navigation`, plus `vaults` and, when VSCodian PDF provides it,
  `pdfLinkFragments`. Listens to `vault/resolved` and
  `vault/changed`.
- Settings: `vscodian.markdown.plugins.outgoingLinks.enabled` (default true, as Obsidian's core plugin is);
  `vscodian.markdown.outgoingLinks.sortOrder` (default `document`);
  `vscodian.markdown.outgoingLinks.extraContext` (default `false`).

## Limits and differences from Obsidian

Compared with Obsidian as read in Obsidian 1.16.2.

- Extra here: a title button that sorts the same rows, and the mentioned notes,
  by file name or modified time (created-time sorts are not offered), and
  **Show More Context**.
- Unlinked mentions are grouped by the note mentioned, not one flat list, and
  have no **Link this file** button. Groups are ordered by each one's first
  mention.
- A link to a page of a PDF is found, because VSCodian opens it there;
  Obsidian marks it with a question mark.
- A row has no right-click menu, middle click or hover preview.
- Which Markdown destinations are internal follows the rest of VSCodian: one
  that starts with a URL scheme is external.
- A canvas has no links listed.
- A property named by a whole number (`2024:`) lists its links before those of
  the properties written ahead of it, smallest number first: the index keeps
  properties as an object, which orders such keys so.
- A Markdown link in a property is listed here, but the index does not have it:
  Backlinks, the graph and link updates do not see it.
- VS Code's Settings titles the switch **Outgoing Links: Enabled**, from its
  ID, though the view is named Forward Links.
