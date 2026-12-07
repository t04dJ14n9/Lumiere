# Properties

Edit frontmatter in an inline sheet with typed values, pills, property menus and
keyboard navigation, like Obsidian 1.14.4’s Properties in document. The File
Properties view in the Lumiere side bar shows the same sheet for the note in
front, as Obsidian's File properties view does. The **All Properties** view
lists the vault's properties with their note counts and types, and renames
one across the vault, like Obsidian's All properties view.

## How it works

A Live Preview widget reconciles the sheet against the latest frontmatter while
retaining focused draft inputs. Edits use the pure YAML operations and become one
outer-document transaction. List and chip drafts resolve the selected occurrence
against current values before committing, so a stale render cannot replace a
concurrently edited list. Save participants commit drafts and reject invalid
input. Nested maps render as Obsidian Unknown (`JSON.stringify`). `sources` is a property like any other, as in Obsidian: a list of links is a List whose links open, a list of maps is Unknown. Lists show every item, as in Obsidian; `properties.listPreviewCount` (default 0, off) caps them behind a disclosure. Unsupported/tagged YAML prefers Source mode. If a settable value's slice cannot
parse independently, a serialized copy keeps it editable. Blank row/value space
focuses the value editor; native field, pill and link clicks keep their own actions.
A Text value or List item containing a single `[label](destination)` or `[[wikilink]]` opens from its label.
The Text pencil and the pill editor show the original link syntax. Copy item copies that syntax.
Replaced anchors materialize their external aliases with exact integers.
Types are a vault-wide registry keyed by
property name, scoped by the injected vault root (`vault-types.ts`): the
vault's `.obsidian/types.json`, as Obsidian keeps it (`multitext` is List),
with types chosen in Lumiere on top. Types are only read from
`types.json`: a type changed in Lumiere is stored in Lumiere's workspace
storage, and Obsidian does not see it. (`vault-types.ts` asks
`obsidianCompat` to write the registry when the vault has one, but every
host refuses that write, having no atomic conditional write, so the change
always lands in Lumiere's storage.) No `.obsidian` folder is ever created. Changing a type changes no YAML; a mismatched value
retains its warning until edited. Collapse is remembered per note and
shared by that note's panels. New rows remain drafts until their names are
accepted.
Before the sheet exists (the Properties chunk loads after the editor's first
paint), the first-paint snapshot and Live Preview's placeholder draw its
skeleton: one row per top-level key, read by a line scan with no YAML parse
(`markdown/properties/frontmatter-skeleton.ts`), in the sheet's own classes and
muted, so the browser lays it out as it will lay out the sheet. When the
scan reads every row exactly the text below does not move when the sheet
replaces it, and the sheet starts from the height the skeleton measured
(`widget.ts`), so the line numbers below it do not shift while CodeMirror
measures. The sheet fades from the skeleton's opacity to full once, while the
note opens.

All Properties is the window half (`view.ts`). It starts with the extension,
so its commands work before any Lumiere editor, but reads nothing until the
view is shown. Then it binds to the active note's vault (or the workspace's)
and builds a census of the indexed notes' properties once (`view-census.ts`):
names folded by letter case, a note counted once per property, the spelling
most notes use. Changed paths are collected from the index's events and
applied only when its `paths` or `properties` counter moved, so typing in a
note's body costs nothing and a changed header costs that note. Hidden, it
drops the census and listens to nothing. Rename Property… waits for indexing,
fixes the notes it will touch, asks for the name and confirms the count, then
reads each note's live text, renames the key as that note spells it
(`markdown/properties/vault-rename.ts`) and saves the notes that were clean.

## Files

- `manifest.ts`: display configuration, feature identity and Add File Property.
- `api.ts`: editing and heading-focus event types.
- `protocol.ts`: validated type, vault-name and disclosure RPC.
- `host.ts`: shared stores and per-panel RPC registrations.
- `type-store.ts`: vault/name preferences and shared subscriptions.
- `vault-types.ts`: `types.json` types with Lumiere's preferences on top.
- `collapse-store.ts`: per-note disclosure persistence (as in Obsidian) and same-note subscriptions.
- `collapse-store.test.ts`: disclosure propagation, rendering and reopen checks.
- `folding.ts`: Toggle Fold Properties, and collapsing the sheet on Fold All
  and Unfold All.
- `folding.test.ts`: the front matter's fold and both commands.
- `property-names.ts`: vault metadata and registered-name suggestions.
- `view.ts`: the All Properties plugin: its tree, commands and listeners.
- `view-ids.ts`: the view's command, setting and context ids, and row ids
  that carry their vault.
- `view-refresh.ts`: binding to the active vault, refreshes while visible,
  dropping stale ones, nothing while hidden.
- `view-census.ts`: one vault's census, caught up from changed paths.
- `view-tree.ts`: rows, type icons and tooltips.
- `view-notes.ts`: the counted notes and the picker a row's click opens.
- `rename-in-vault.ts`: Rename Property… across the vault and moving the
  old name's type.
- `rename-report.ts`: what a rename did, told note by note.
- `name-suggestions.ts`: one pending row’s accessible filtered popup.
- `webview.ts`: named display, controls, preferences and draft-flush registrations.
- `presentation.ts`: display changes and a sheet for notes without YAML.
- `presentation.test.ts`: repeated Add/display calls retain pending rows.
- `context.ts`: internal sheet adapter capabilities.
- `editing.ts`: source edits, focus and registry/disclosure presentation state.
- `edit-transaction.ts`: pure edit/order composition into one ChangeSet.
- `edit-transaction.test.ts`: stale, no-op, rename, removal and order coverage.
- `widget.ts`: Live Preview sheet widget lifetime and reuse; its first height
  guess is the skeleton's measured one.
- `sheet.ts`: DOM reconciliation and draft preservation.
- `link-status.ts` updates property link styling when vault resolution changes.
- `property-link.ts` renders standalone Markdown links and wikilinks in property values.
- `sheet-html.ts`: measured structure, inline widgets, warning and pending-row HTML.
- `sheet-html.test.ts`: type, escaping, recursive alias and control-rendering units.
- `sanitize.ts`: property-specific sanitized HTML policy.
- `rows.ts`: row reconciliation and focused field retention.
- `fields.ts`: checkbox and scalar field registrations.
- `field-draft.ts`: scalar and raw YAML drafts, validation and commit/cancel focus.
- `controls.ts`: structural controls, retained panel bindings and ordering.
- `control-edits.ts`: structural transactions and focus restoration.
- `row-name.ts`: quiet name validation and rename-to-value focus.
- `row-menu.ts`: checked type submenu and row clipboard/removal actions.
- `row-navigation.ts`: row keyboard routing and focus movement.
- `row-click.ts`: blank row/value click routing that preserves controls and links.
- `row-click.test.ts`: pointer focus, field/link actions and modifier selection units.
- `field-bindings.test.ts`: current-source editing and embedded-source read-only controls.
- `controls.test.ts`: removal focus and key-routing unit tests.
- `form.ts`: inline pending rows, suggestion acceptance and shared heading collapse; Obsidian heading `j` / add-button `j`/`k`.
- `form.test.ts`: retained drafts, quiet rejection and deferred YAML creation.
- `heading.ts`: sheet heading focus and paging.
- `lists.ts`: list reconciliation and add/remove transactions.
- `list-input.ts`: add-item input events, composition and save handling.
- `list-values.ts`: supported YAML scalar/list values and tag normalization.
- `chips.ts`: chip focus, menus and clipboard bindings.
- `chip-actions.ts`: narrow actions available to chip bindings and drafts.
- `chip-draft.ts`: one chip's commit/cancel and post-commit focus recovery.
- `chip-values.ts`: occurrence matching against a concurrently changed list.
- `selection.ts`: row selection and structured clipboard payloads.
- `order.ts`: sorting, row drag ordering and cancellation.
- `value-input.ts`: native/contenteditable text, validity and selection operations.
- `clipboard-values.ts`: bounded, validated YAML clipboard mapping parsing.
- `parity.test.ts`: regressions demonstrated failing on the starting implementation.
- `rules.test.ts`: name/type/menu/tab/tag/clipboard pure rules.
- `interaction.test.ts`: actual field/row/pill event and commit wiring with narrow fakes.
- `editing.test.ts`: edit ordering, stale headers, chip identity and RPC checks.
- `list-values.test.ts`: list normalization and scalar identity checks.
- `host.test.ts`: preference RPC lifecycle.
- `type-store.test.ts`: persisted preferences and shared-store notifications.
- `file-view.ts`: the File Properties view's window plugin and command.
- `file-page.ts`: one shown view: its page, the note in front, frontmatter
  pushes, the save flush and type updates.
- `file-requests.ts`: the page's requests: edits, names, types, save, undo,
  redo, links and the clipboard.
- `file-edits.ts`: LF text, frontmatter reach and applying one edit to a
  document.
- `file-links.ts`: links clicked in the view, resolved in the note's vault.
- `file-protocol.ts`: the view's validated messages, both ways.
- `file-html.ts`: the view's page.
- `properties.css`: sheet and field styling, bundled through
  `src/webview/styles/index.css`.

## Services, events and settings

The host injects `rpc`, `vault` and the host service `storage`, and
optionally `obsidianCompat` for `types.json`; the webview injects `editor`,
`document`, `livePreview`, `commands`, `rpc` and `menu`. The webview provides
`propertyRenderers`, so another feature can replace one property's markup.
Widgets bind sheet content; heading interactions call `editor/focusTitle`.
Edits emit `render/changed` and `editor/clearProjection`; RPC receives type
preferences and shared disclosure, which draw again only the sheet, and only
when the answer differs from what the editor holds (every open is answered,
and the host echoes each change a panel makes): the sheets in the page are
reconciled in place. For a sheet scrolled out of the page, Live Preview
updates the block's stored height if its estimate changed; the sheet reads
the current types and disclosure when it comes back.
The sheet starts collapsed when the `ready` answer said so
(`livePreview.propertiesCollapsed`). Name suggestions use indexed vault
metadata.
Toggle Fold Properties collapses or expands the sheet, as its heading does;
where the YAML shows as text (Source mode, or `display` `source`) it folds
or unfolds the front matter instead, as Obsidian 1.15.0 does in Source mode,
through CodeMirror's fold state (nothing while the Folding plugin is off).
Listens to `folding/allCommand`: Fold All and Unfold All both collapse the
sheet of a note with front matter, as in Obsidian, where neither expands it.
The File Properties view injects `views`, `activeEditor`, `hostDocuments`,
`hostCommands`, `clipboard`, `navigation`, `storage` and `vaults`, and
optionally `obsidianCompat` and `editors`; it shares the type store with the
inline sheets (`sharedStores`).
Settings are `lumiere.markdown.properties.display`
(`visible`, `hidden`, `source`) and `lumiere.markdown.plugins.properties.enabled`.

All Properties injects the host services `settings`, `hostCommands`,
`hostDocuments`, `views`, `activeEditor`, `dialogs` and `storage`, plus
`vaults`, and optionally `obsidianCompat`; it listens to `vault/resolved`,
the type store and `obsidianCompat`'s config changes. Its setting is
`lumiere.markdown.properties.viewSort` (`frequency`, the default,
`frequencyReverse`, `name`, `nameReverse`); `plugins.properties.enabled`
turns it off with the sheet, as the core plugin does in Obsidian.

## Limits and differences from Obsidian

A note whose Properties are stored collapsed (`collapse-store.ts`) gets the
heading alone: the host reads the flag from the workspace's storage
(`shared/properties-collapse.ts`) when it builds the snapshot and says it in
the `ready` answer (`propertiesCollapsed`), the snapshot's layout key carries
it, and Live Preview's placeholder draws the same. A snapshot drawn for the
other state than the answer names is dropped at once, never kept to jump. A
value the scan cannot read (a nested map, a block scalar, an anchor, a list of
over 50 items, a sheet of over 40 rows) is drawn as one line, which ends the
snapshot there.
Native TextDocument save and undo are authoritative. Menus use the editor menu
service; structured clipboard uses the `obsidian/properties` payload. Type
preferences follow the root supplied by the vault service. Source mode shows YAML; there, unlike Obsidian, the gutter and Fold All do
not fold the front matter (only Toggle Fold Properties does). Removing the last
property leaves a blank line where the fence was when the body opens with a
`---` block, so that block stays body text rather than becoming the properties;
Add File Property can temporarily show the sheet when properties are hidden.
Collapse state is kept in the VS Code workspace's storage, so it is not shared
with unrelated workspaces. Native picker appearance depends on Chromium, OS and locale. Heading/add markup includes Obsidian class aliases (`metadata-properties-title`, `collapse-indicator collapse-icon`, `metadata-add-button`) and a lucide-plus add control. Unfocused text values clamp to three lines with a 300px max height, as in Obsidian 1.14.4; focus expands them with scroll. The sheet uses 0.875em metadata type, 8px top padding, 2rem bottom margin, 3px row gap, 6px hover/focus rings, and link values (`metadata-link`) padded 4px 8px like Obsidian's `--metadata-input-padding` (VS Code colours). Value inputs use Obsidian `--metadata-input-padding` (4px 8px). List, tags and aliases pills use Obsidian `.multi-select-pill` chrome (transparent fill, 1px border, 2em radius, content/remove `--pill-padding-x`, focus ring via `::after`). Daily
note links are not provided because the editor has no daily-note capability.
Unknown nested maps use Obsidian `mod-unknown` JSON with 4px 8px padding (`--metadata-input-padding`). YAML drafts must parse independently; external references use serialized copies,
which may lose original formatting or precision when committed. Recursive aliases,
tagged collections (including `!!pairs`, `!!map` and `!!set`), and non-finite floats
(`.inf`) remain display-only with a Source mode message. Top-level YAML `!!timestamp`
(and YAML 1.1 date) scalars render as editable Date / Date & time controls, matching
Obsidian; a commit writes a plain `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` string (seconds
kept when non-zero) and drops the tag.
Concurrent frontmatter changes reject an active draft without overwriting source.

The File Properties view ignores `properties.display` and the per-note
collapsed state, and has no heading to fold. Undo and Redo from the view move
the focus to the note's editor, since VS Code undoes in the focused editor.
Links in it open notes they resolve to in the note's vault, and web and mail
links; a link to a missing note creates nothing, and a heading or block part
is not followed. Type changes go to Lumiere's own type store, as the inline
sheet's do, until Obsidian's `types.json` can be written safely (the
`obsidian-config-writer` branch). The view reads `types.json` through
`obsidianCompat`, which the inline sheets in editor panels do not receive.

## File Properties view

A webview view in the Lumiere container (`lumiere.markdown.fileProperties`,
Show File Properties). The window plugin (`file-view.ts`) only registers it at
activation; the page (`webview/fileProperties/`, its own build entry
`fileProperties.js`, which the build checks holds no CodeMirror) and every
listener start when VS Code shows the view (`file-page.ts`). The note is the
active tab's, in Lumiere or a text editor, inside a workspace folder or not:
its types are those of the vault `vaults.forDocument` gives it.

The host sends the note's frontmatter (LF line ends) when the page opens and
when the frontmatter changes; typing in the body sends nothing, and changes
past the block are skipped by their offsets alone. Each note gets a token;
the page names the note by it.

Edits are acknowledged (`webview/fileProperties/ledger.ts`). The sheet
commits synchronously, so the page accepts an edit at once and shows it on top
of the frontmatter the host last confirmed, then sends edits one at a time,
each with that confirmed frontmatter. The host reads the note, checks the
frontmatter still reads it, computes the edit and applies it as one
replacement with no wait between (`file-edits.ts`), and answers with the
frontmatter after it. A refusal drops the note's queued edits and puts their
drafts back in their inputs with the reason (or quotes them when the input is
gone). When the frontmatter changes elsewhere while edits are queued, the ones
not yet sent are handed back the same way rather than sent against the newer
text. Edits made before a tab switch still go to their note, never to the new
one; a draft that cannot be committed then is kept and typed back when the
note is in front again. Any save of the note (a text tab's Ctrl+S included)
first asks the page to commit its drafts and waits for their edits, up to
VS Code's save budget; a draft that is invalid or refused is reported on the
sheet, and the sheet's own Save does not save then. Undo and Redo run after
the edits sent before them.

Limit: VS Code destroys a hidden view's page (`retainContextWhenHidden` is
off), so edits accepted but not yet sent when the view is hidden are lost;
the edit in flight still lands. Only rapid edits followed at once by hiding
the view reach this.

All Properties: a click lists the notes with the property, where Obsidian
searches `[name]`, because there is no Search pane yet. Excluded files are
not counted, as the Tags view leaves them out. A property's type is shown,
not changed, in the view: Change Type waits for a safe `types.json` writer.
A property only in `types.json`, used by no note, has no row. A type is the
chosen or built-in one, else the one every non-empty value suggests, else
"mixed". Rename skips, and lists, a note that already has the new name in
any letter case (it never merges values), one with the old name twice in
different case, one whose YAML is invalid, and one where the new name would
read back as something else (`a,b` in a flow mapping); Obsidian's rules for
these were not compared. A note the index could not parse is checked but not
renamed, since the confirmation did not count it; a vault index restored
from its snapshot no longer knows which notes those were. A numeric key
(`2026:`) has a row but is skipped as invalid. A clean note is saved after
the edit unless someone typed in it meanwhile. As in the Tags view, an
active note outside every workspace folder shows the workspace's vault. The
type moves to the new name in Lumiere's store (`types.json` is read-only)
and only when no note, excluded ones included, keeps the old name, and no
renamed note failed to save. Undo is
per note. The default order and the sort items follow Obsidian's Tags pane,
unverified for All properties.

## The caret never enters the block

As in Obsidian, the text caret cannot be inside the frontmatter while it is shown as a
widget (`caret-guard.ts`): every selection endpoint in it moves to the start of the body
(arrow keys, Home, Select All, Shift selections, reveals, undo, opening the note), and
typing, deleting or moving lines never touches it (Backspace at the body start does
nothing). Property edits are not user input events, so they pass. ArrowUp on the first
body line focuses the Add property button (`heading.ts` `enter`), and the Add button
walks back up the rows or down to the text. Measurements:
`docs/obsidian-measurements/properties/`.
