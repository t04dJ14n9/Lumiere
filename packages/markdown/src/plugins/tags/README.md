# Tags

Renders clickable tags and finds notes containing a tag or its descendants,
corresponding to Obsidian's inline tags and tag search. The **Tags** view in
the VSCodian activity-bar container lists every tag in the vault, nested by `/` with parents open, or as a
flat list when you turn nesting off, like Obsidian's Tags view;
clicking a tag runs the same search, and **Find Tag…** on its title bar
finds a tag by typing part of it. A tag can be renamed or moved across the
vault from its row, as in Obsidian 1.16's Tags view.

## How it works

An inline renderer marks tags as styled text, never hidden, so the caret goes
where a tag is clicked, as in Obsidian; a click on one also searches. A
post-processor binds tag buttons inside rendered blocks and embeds. A delegated listener also handles shared
tag placeholders in reconciled property widgets. A validated RPC request
queries existing vault metadata, including YAML and footnote tags, then opens a
native quick pick. Matching is case-insensitive and hierarchical; excluded files
are omitted. No per-request filesystem scan or note read occurs.

What counts as a tag is Obsidian 1.14.4's rule, measured over every BMP
character (`src/markdown/tags/grammar.ts` and `markup.ts`), and Live Preview,
the index and rendered HTML share it. A tag is `#` and a run of tag characters
that is not only ASCII digits. Whitespace, ASCII punctuation other than `-`,
`/` and `_`, and the General and Supplemental Punctuation blocks (`–`, `“`,
`…`) end a tag; CJK and full-width punctuation, `·`, symbols and emoji do not.
A tag starts only at the start of a block's text, after whitespace, right
after another tag (`#a#b`), or right after inline markup: paired emphasis,
highlight or strikethrough (`**#a**`), a closed `[…]` (`[#a]`), or the end of
a code span, math, comment, HTML tag, link or escape. Any other character
before `#` means no tag: `(#a)`, `中#a`, `，#a`, `!!#a`. An image's alt text
holds no tags. Properties give tags through `tags`, under any capitalisation
(the first in the note): its values are trimmed, lose one leading `#`, and
must then be a whole tag (read in Obsidian 1.16.2).

Typing a tag offers the vault's tags where Obsidian's list opens (measured):
for a `#` at the start of a line or after whitespace, with tag characters up
to the caret and no `#` right after it (`suggestions.ts`). Unlike a tag, the
list does not open after markup or another tag (`**#a`, `#a#b`), and it opens
for digits alone (`#12`).

The Tags view is a window-level half (`view.ts`), because a view outlives any
one editor panel. It takes the active note's vault, or the workspace's when no
note is open, and builds the tree with the ported tag tree
(`src/markdown/tags/tree.ts`) from indexed metadata (`tree.ts`). Tags that
differ only in case are one entry, spelled the most used way (the first seen
on a tie). One trailing slash is ignored: `#a/` is the tag `a`. Counts are
uses, as in Obsidian's Tags pane: every use of a tag counts, and a parent
counts each use of its descendants.
Excluded files are left out, as in search. The view rebuilds 300 ms after the
vault re-resolves, the active note changes or settings change, and only while
it is visible. Both halves follow `vscodian.markdown.plugins.tags.enabled`. The view is in the VSCodian activity-bar container whichever editor is active, and says to open a note in VSCodian until the plugin runs.

**Edit Tag**, in the right-click menu of a tag in the note's text (Live
Preview or Source), selects its name without the `#`, to be typed over; it
renames nothing else (read in Obsidian 1.16.2). In an open table cell the item
is at the end of the table's menu. Tags in rendered blocks, such as callouts
and table cells not yet open, have no such item: their source is not on screen
(the right-click that opens a cell does not offer it, the next one does).

## Renaming and moving tags

A tag's row has **Rename…** and **Move to…** in its right-click menu; F2 is
Rename… for the row the arrow keys are on (the selected row when none is, as
after a rename), and a row dragged onto another tag or onto the empty area
moves under it or to the top level (read in Obsidian 1.16.2). VS Code's arrow
keys move a tree's focus, not the selection an extension can read, so the F2
keybinding asks for the focused row by the argument VS Code's view title
buttons send (`$focusedTreeItem`, read in 1.148; not part of the API). A key
you bind to Rename… yourself has no such argument and renames the selected
row.

- **Rename…** asks in VS Code's input box, prefilled with the last segment in
  the nested view and the whole name in the flat one. The text is trimmed and
  loses one `#`; in the nested view it replaces the last segment only. It is
  checked while typing: a whole tag with no empty segment, not all digits,
  and not below the old one. Unchanged or empty text does nothing.
- **Move to…** lists the top level and the other tags (20 at most) and moves
  the tag, with its last segment only, under the chosen one. Text that names
  no listed tag adds a row that moves under it as a new tag.
- A drop moves the tag as Move to… does, at once unless it merges. Onto
  itself, a tag below it or its parent, nothing happens.
- Tags below the renamed one move with it, matched ignoring case by whole
  segments (`#a` takes `#a/x`, not `#ab`).
- When a new name belongs to another tag already, a **Merge tags** question
  says what merges and how many notes change.

Every Markdown note of the view's vault is changed, except excluded files and
files in dot folders (which are not indexed): the tags in its text, wherever
VSCodian reads a tag (a Markdown link's text included), and the items of its
`tags` property. Code, math, wikilinks, link targets, image alt text, HTML
attributes, comments in `<!-- -->` and query blocks are never changed. A
property keeps its comments, quoting, list style and line endings; only the
items that change are written, and a renamed item that now repeats another is
dropped. A property item without spaces is renamed when it is the old tag or
starts with it and a `/`, even when it is no whole tag (`a/v1.2`), which the
view does not list. A note is left as it is, and named, when it is read-only, or when it
cannot be changed without damage: its tags property uses an anchor, an alias,
a tag or a block scalar where it would change, its properties are not valid
YAML and the lines of its `tags` property seem to name the tag, or the new name
would change how the text around it reads.

All notes are changed by one edit. Notes that had no unsaved changes are
saved; a note with unsaved typing is changed in the editor, typing included,
and left unsaved. A note that changes while the edit is on its way is read
again, and skipped and named after three tries. To VS Code the rename is one
edit, so one **Undo** in a changed note takes it back in every note. VS Code
does not save what it takes back: the notes that were not open come up as tabs
that show the unsaved mark only once they are looked at, and Save All passes
over the ones that were not.
From 20 notes on a notification counts them, with **Cancel** until the first write. The result says how many
notes and nested tags changed, and names what could not be changed. The view
then selects the renamed tag's row, and rows that were closed stay closed
under their new names (a merge target keeps its own state).

## Files

- `manifest.ts`: default enablement and host/webview declarations.
- `protocol.ts`: grammar-validated tag search request.
- `webview.ts`: the inline tag mark, click-to-search, Follow Link on a tag
  (`tagAt`), and rendered-button lifetime.
- `menu-tag.ts`: Edit Tag and the context key that offers it.
- `search.ts`: metadata filtering and quick-pick query ranking.
- `suggestions.ts`: plugin-owned completion trigger through `suggest/trigger`.
- `host.ts`: RPC, native picker and contained note opening (per panel).
- `tree.ts`: the Tags view's tree source over the ported tag tree.
- `view.ts`: the Tags view's window plugin, refresh and click-to-search command.
- `rename.ts`: Rename…, Move to… and drops, one rename at a time.
- `rename-prompts.ts`: the name prompt, the Move to… list, the merge question
  and the result messages.
- `rename-apply.ts`: the one edit over the vault's notes, and their saves. The
  text changes of one note are `src/markdown/tags/rewrite.ts` (body) and
  `property.ts` (the `tags` property); the names are `rename.ts` there.
- `../../../test/unit/tags/rename-*.test.ts`: names, one note's rewrite, and
  the flow from the view.
- `../../../test/unit/tags/search.test.ts`: indexed search and host lifecycle units.
- `../../../test/unit/tags/view.test.ts`: use counts, case merging, flat and
  frequency modes, excluded files, click-to-open and the enabled setting.
- `../../../test/unit/tags/suggestions.test.ts`: where the tag list opens, as
  measured in Obsidian.
- `tags.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Webview injects `editor`, `livePreview`, `commands` and `rpc`; the panel host injects `rpc`,
`vault` and the host services `hostCommands`, `dialogs`, `views`, `activeEditor`, `settings` and `navigation`; the view injects the host services `hostCommands`, `dialogs`, `views`, `activeEditor`, `settings`, `hostDocuments` and `workspace`, plus `vaults`. Provides no
services. The webview listens to `render/postProcess`, to `suggest/trigger`
for its own completion syntax, and to `links/followToken`: Follow Link (or
Open Link in New Tab or to Side) on a tag searches for it, as a click does
and as Obsidian's commands do; the view listens to `vault/resolved`, and to
`vault/changed` for a file created, deleted or renamed. Emits no kernel events. Settings: `vscodian.markdown.plugins.tags.enabled` (true),
`vscodian.markdown.tags.viewSort` (`frequency`, `frequencyReverse`, `name` or
`nameReverse`, default `frequency`) and `vscodian.markdown.tags.viewNested`
(true: nested, as in Obsidian; the title bar cycles the four orders). **Find Tag…**
(`vscodian.markdown.tags.find`, no key) is on the view's title bar and, while
a VSCodian editor is active, in the palette: a quick pick of every tag with its use count, most used first,
narrowed by fuzzy match as you type (`pickTag` in `search.ts`); picking one
lists its notes. The list holds the tags indexed when it opens, for the
vault the view shows; a vault with no tags says so. The view registers the internal
`vscodian.markdown.tags.search` command for its clicks, and
`vscodian.markdown.tags.rename` (F2 while the view has focus) and
`vscodian.markdown.tags.moveTo` for a row's menu, neither in the palette.

## Limits and differences from Obsidian

VS Code's trees have no field in a row, so the new name is asked in the input
box, where clicking elsewhere cancels (Obsidian confirms). Enter on a row runs
its search on every system, so only F2 renames (Obsidian also renames with
Enter on macOS). A drag shows no "Move into" hint, and VS Code marks a row or
the empty area as a target even when a drop there does nothing. Obsidian writes the whole properties block again, losing
comments and quoting, and drops a byte order mark; VSCodian changes the tag
items only. Obsidian renames in the saved file and merges unsaved typing
afterwards; VSCodian changes the open document. Obsidian has no undo for a
rename. The merge question has no preview of the edits.

Uses a native quick pick for search results, not the search pane that
Obsidian's tag click opens. Sorting
(frequency ↔ name) and nesting toggles sit on the Tags view title bar (and
remain available as settings). Search and the view
reflect currently indexed metadata; hidden and excluded files follow the
vault's policy. Full visual interaction parity remains for owner comparison.

The markup a tag may follow is read from the text around the `#`, not from
the syntax tree, so it can differ where the block structure does: a lone `*`
on the next line closes `*#a` here, not in Obsidian. Inline footnotes
(`^[#a]`) are indexed like Obsidian. Tag suggestions also open inside
fenced/inline code and source-mode frontmatter, as in Obsidian 1.14.4; link
suggestions stay blocked there.
