# Properties

Edit frontmatter in an inline sheet with typed values, pills, property menus and
keyboard navigation, like Obsidian 1.14.4’s Properties in document.

## How it works

A Live Preview widget reconciles the sheet against the latest frontmatter while
retaining focused draft inputs. Edits use the pure YAML operations and become one
outer-document transaction. List and chip drafts resolve the selected occurrence
against current values before committing, so a stale render cannot replace a
concurrently edited list. Save participants commit drafts and reject invalid
input. `sources` is a property like any other, as in Obsidian: a list of links is a List whose links open, a list of maps is JSON. Lists show every item, as in Obsidian; `properties.listPreviewCount` (default 0, off) caps them behind a disclosure. JSON is inferred from each value and stays out of the vault type registry.
As in Obsidian, a Text or List field lists, on focus and while typing, the
values other notes have under the same property; a value starting `[[` lists
the editor's own link suggestions, and Tags lists the vault's tags. Up and
Down choose, Enter or Tab takes the row (in Tags and after `[[`, Tab only types
it), Shift+Enter keeps what was typed, and Escape closes the list before it
leaves the field. Blank row/value space
focuses the value editor; native field, pill and link clicks keep their own actions.
A Text value or List item containing a single `[label](destination)` or `[[wikilink]]` opens from its label.
So does one that is only an `http(s)` or `mailto:` address or an email address, as in Obsidian, which also links addresses of other schemes; those stay text here.
The Text pencil and the pill editor show the original link syntax. Copy item copies that syntax.
Escape in a name or value field restores it and focuses its row, and Escape on
the row goes to the text, as in Obsidian.
Replaced anchors materialize their external aliases with exact integers.
Types are a vault-wide registry keyed by
property name, scoped by the injected vault root (`vault-types.ts`): the
vault's `.obsidian/types.json`, as Obsidian keeps it (`multitext` is List),
with types chosen in VSCodian on top. Types are only read from
`types.json`: a type changed in VSCodian is stored in VSCodian's workspace
storage, and Obsidian does not see it. (`vault-types.ts` asks
`obsidianCompat` to write the registry when the vault has one, but every
host refuses that write, having no atomic conditional write, so the change
always lands in VSCodian's storage.) No `.obsidian` folder is ever created. Changing a type changes no YAML. As in Obsidian, a value that does not fit
the type is shown in the control that fits it, under the type's icon and a
warning; a click on the warning switches the row to the type's control. An empty
property with no assigned type takes the kind the same name has in other
notes; the host sends those kinds apart from the types and never stores them.
As in Obsidian, a string reads as a date only when the calendar has that day,
and its time may follow a `T` or a space; editing it writes the `T` form. A
date stands in a date and time field, and the other way round, unchanged until
edited.

A date or date and time is a field of segments, as in Obsidian 1.16.2
(`date-field.ts`): the sheet's markup draws its text (`date-markup.ts`), and
the rules (typing, stepping, paste, what leaving writes) are pure
(`markdown/properties/dates/`). Digits fill a segment and move on, Up and Down
step it, Ctrl/Cmd+A takes the whole date, Copy gives the stored form and Paste
replaces the value; Ctrl/Cmd with an arrow, Home or End does nothing. It is
written once, on leaving, as `2024-05-02` or
`2024-05-02T09:07:00`; a save while it has focus takes a finished value and
leaves a half-typed one. A press on a date part opens a calendar, one on a
time part the hours and minutes, and Alt+Down moves the keyboard into the
calendar; their code loads when first opened. Collapse is remembered per note and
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

## Files

- `manifest.ts`: display configuration, feature identity and Add File Property.
- `api.ts`: editing and heading-focus event types.
- `protocol.ts`: validated type, vault-name and disclosure RPC.
- `host.ts`: shared stores and per-panel RPC registrations.
- `type-store.ts`: vault/name preferences and shared subscriptions.
- `vault-types.ts`: `types.json` types with VSCodian's preferences on top.
- `collapse-store.ts`: per-note disclosure persistence (as in Obsidian) and same-note subscriptions.
- `collapse-store.test.ts`: disclosure propagation, rendering and reopen checks.
- `folding.ts`: Toggle Fold Properties, and collapsing the sheet on Fold All
  and Unfold All.
- `folding.test.ts`: the front matter's fold and both commands.
- `property-names.ts`: vault metadata and registered-name suggestions.
- `name-suggestions.ts`: one pending row’s filtered property names.
- `suggestion-popup.ts`: the accessible list under a name or value field.
- `value-suggestions.ts`: when a value field's list opens and what its keys do.
- `value-choices.ts`: what a Text, List or Tags field offers.
- `value-sources.ts`: those choices asked of the host and the `suggest` service.
- `value-suggestions.test.ts`: fields, keys and ranking.
- `draft-flush.ts`: commits drafts before a save.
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
- `paste.ts`: copied properties pasted into the note's text.
- `paste.test.ts`: that paste, with and without a header.
- `rows.ts`: row reconciliation and focused field retention.
- `fields.ts`: checkbox and scalar field registrations and the on-demand JSON editor.
- `field-draft.ts`: scalar, JSON and raw YAML drafts, validation and commit/cancel focus.
- `code-box.ts`: JSON and YAML colouring, the box a code field shares with it and the reason under a refused draft.
- `json-problem.ts`: where a JSON draft stops being JSON.
- `controls.ts`: structural controls, retained panel bindings and ordering.
- `control-edits.ts`: structural transactions and focus restoration.
- `row-name.ts`: quiet name validation and rename-to-value focus.
- `row-menu.ts`: the type submenu (checked for one row, applied to every
  selected one) and row clipboard/removal actions.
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
- `value-input.ts`: native, contenteditable and date field text, validity and selection operations.
- `date-markup.ts`: a date field's segments as the sheet draws them.
- `date-field.ts`: its focus, keys, pointer and saving.
- `date-field-text.ts`: its typing, input method and clipboard.
- `date-popup.ts`, `date-popup.css`: where a popup stands and when it closes.
- `date-calendar.ts`, `date-times.ts`, `date-popup-dom.ts`: the calendar, the time list and their elements.
- `date-settings.ts`: the date settings, answered to Bases, redrawn on change.
- `date-alignment.test.ts`: a date starts where other values do.
- `clipboard-values.ts`: bounded, validated YAML clipboard mapping parsing.
- `parity.test.ts`: regressions demonstrated failing on the starting implementation.
- `rules.test.ts`: name/type/menu/tab/tag/clipboard pure rules.
- `interaction.test.ts`: actual field/row/pill event and commit wiring with narrow fakes.
- `editing.test.ts`: edit ordering, stale headers, chip identity and RPC checks.
- `list-values.test.ts`: list normalization and scalar identity checks.
- `host.test.ts`: preference RPC lifecycle.
- `type-store.test.ts`: persisted preferences and shared-store notifications.
- `properties.css`: sheet and field styling, bundled through
  `src/webview/styles/index.css`.

## Services, events and settings

The host injects `rpc`, `vault` and the host services `storage` and
`dialogs`, and optionally `obsidianCompat` for `types.json`; the webview injects `editor`,
`document`, `livePreview`, `commands`, `rpc` and `menu`, and optionally
`suggest` for `[[` in a value. The webview provides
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
Enter takes the highlighted name; Shift+Enter, and Tab or a save before the
arrows are used, keep the typed text. Names the note already has are not
offered, as in Obsidian.
Toggle Fold Properties collapses or expands the sheet, as its heading does;
where the YAML shows as text (Source mode, or `display` `source`) it folds
or unfolds the front matter instead, as Obsidian 1.15.0 does in Source mode,
through CodeMirror's fold state (nothing while the Folding plugin is off).
Listens to `folding/allCommand`: Fold All and Unfold All both collapse the
sheet of a note with front matter, as in Obsidian, where neither expands it.
Add property and Add alias refuse a note whose properties are not valid YAML;
the webview tells the host (`invalidYaml`), which shows an error message, so
the refusal is visible in Source mode and with the sheet hidden too.
Such a note's sheet shows the error, the YAML and a Show source button, which
opens the note in VS Code's text editor.
Settings are `vscodian.markdown.properties.display`
(`visible`, `hidden`, `source`), `properties.listPreviewCount`,
`properties.dateFormat` (`default` or one of eight formats),
`properties.firstDayOfWeek`, `properties.use24HourTime` (`default`, `on`,
`off`) and `vscodian.markdown.plugins.properties.enabled`. `default` follows
the system's locale as the page sees it, and words VS Code's display language.
The webview answers `properties/datePreferences`, which Bases asks to show its
dates.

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
service; structured clipboard uses the `obsidian/properties` payload, which
pasted into the note's text joins the note's properties, as in Obsidian. Type
preferences follow the root supplied by the vault service. A value's `[[` list leaves out blocks that have no id yet, which Obsidian
offers and gives one. A click on a mismatch warning switches at once, and picking a type from the
menu does not switch; Obsidian asks Update or Cancel for both. Source mode shows YAML; there, unlike Obsidian, the gutter and Fold All do
not fold the front matter (only Toggle Fold Properties does). Removing the last
property leaves a blank line where the fence was when the body opens with a
`---` block, so that block stays body text rather than becoming the properties;
Add File Property can temporarily show the sheet when properties are hidden.
Collapse state is kept in the VS Code workspace's storage, so it is not shared
with unrelated workspaces. A date property has no Open daily note button, and a
base's table cells are not editable, so they show dates as text. Unlike
Obsidian, a stored value that only contains a date (`2024/5/2`, `due
2024-05-02`) is text with a warning, not that date; a paste with some
separators left out is refused unless all are; and a quoted stored date keeps
its quotes when edited. Heading/add markup includes Obsidian class aliases (`metadata-properties-title`, `collapse-indicator collapse-icon`, `metadata-add-button`) and a lucide-plus add control. Unfocused text values clamp to three lines, as in Obsidian 1.14.4; focus expands them with scroll. Any value (text, list, JSON or YAML, shown or being edited) is at most 140px tall and scrolls past that, where Obsidian lets focused text reach 300px and lists grow without a limit. The sheet uses 0.875em metadata type in 22px lines, so every single-line row is 30px and names, icons and values share a baseline; 8px top padding, 2rem bottom margin, 2px row gap. All rows are one grid, so the name column is as wide as the longest name (at most 16em or 40%), where Obsidian's is a fixed width. Hover fills the value and editing puts one ring round it, where Obsidian rings the row. Value inputs and links keep Obsidian's `--metadata-input-padding` (4px 8px); as in Obsidian, only tags are pills (`--tag-color` and `--tag-background`, the colours of tags in the text), and the items of any other list are plain values with an ×; both keep `.multi-select-pill`'s focus ring via `::after`. Names and placeholders are the text colour at 72%, because VS Code's light theme gives `descriptionForeground` the text's own colour. JSON and YAML, shown or edited, are one box (`.mod-unknown`, `.property-code`) in the code font and code block colours: a coloured copy over a textarea with transparent text, so that a selection shows behind the text in every theme, scrolled by the box (`code-box.ts`). Opening the editor moves nothing: it opens when the button is let go, with the text a drag selected, or the caret where the reader pressed. A draft that is refused stays, says why under its box and puts the caret where the JSON breaks; the reason follows the typing until the draft is valid, and another property may be edited meanwhile. Daily
note links are not provided because the editor has no daily-note capability.
VSCodian shows objects and lists containing objects as pretty-printed
JSON, where Obsidian shows Unknown. Focus or click the value to edit. Enter
adds a line, Ctrl/Cmd+Enter commits and Escape cancels. A JSON edit rewrites
the value as block YAML. Values with comments, anchors, aliases, explicit
tags, non-string keys or numbers that JSON cannot preserve open in the
YAML editor.
Tagged, recursive and other unsupported values show their own YAML source
when it can be isolated. A replacement draft must parse independently and
pass the usual YAML checks. Top-level YAML `!!timestamp`
(and YAML 1.1 date) scalars render as editable Date / Date & time controls, matching
Obsidian; a commit writes a plain `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm:ss` string
and drops the tag.
Concurrent frontmatter changes reject an active draft without overwriting source.

Add File Property does nothing on a note whose first line is a `---` that no
later line closes, since that may be a header still being typed.

## The caret never enters the block

As in Obsidian, the text caret cannot be inside the frontmatter while it is shown as a
widget (`caret-guard.ts`): every selection endpoint in it moves to the start of the body
(arrow keys, Home, Select All, Shift selections, reveals, undo, opening the note), and
typing, deleting or moving lines never touches it (Backspace at the body start does
nothing). Text put after the closing `---` of a note that ends there goes on a line of
its own, and the first key typed adds that line. Property edits are not user input
events, so they pass, and so do Find's Replace and Replace all, which change the
header's matches like any other. ArrowUp on the first
body line focuses the Add property button (`heading.ts` `enter`), and the Add button
walks back up the rows or down to the text. Measurements:
`docs/obsidian-measurements/properties/`.
