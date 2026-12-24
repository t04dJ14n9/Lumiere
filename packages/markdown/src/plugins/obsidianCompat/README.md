# Obsidian Compatibility

Uses a vault's Obsidian property types, sixteen Files, Links and editor policies and
its Templates options in VSCodian, like Obsidian's vault configuration. This is a host-only
feature, enabled by default in the Obsidian preset.

## How it works

Core `vault` discovers the root using `vault.rootMarkers`. Compatibility separately
selects `.obsidian` (or `obsidianCompat.configFolder`) under that root, and the host
checks containment and symlinks before reading. Each resolved vault owns its
watchers, last-good snapshots and serialized property-type operation queue.
The plugin registers an in-memory configuration provider; editor initialization,
vault indexing, note creation and rename commands use that shared configuration.
Explicit VS Code values at **any** applicable user/local/remote/workspace/folder
or language layer win over Obsidian candidates, which win over package defaults.
Inspection uses the originating resource and Markdown language scope. No VS Code
settings are written. Watcher changes and plugin teardown notify those consumers.
A vault's configuration is read at once when a VSCodian editor opens a note in
it, when the vault resolves, and at start for vaults already open and for the
notes of VSCodian panels already open (the plugin can start after them, when a
setting turns it on). The active tab waits: its note may be a Markdown file in
VS Code's own text editor, restored at startup with no VSCodian editor open, and
resolving its vault starts the parser worker and indexes the workspace. A few
seconds after start (`WARM_UP_DELAY_MS`) the plugin prepares the note that was
active at start and the one active then, when that note's vault has a root marker
(a VSCodian panel opened in another vault meanwhile must not leave a marked vault
unopened, which Choose Vault for Graph would then omit), skipping any note it
already prepared, and follows the active tab from then on, so the vault is warm
by the time a text tab is switched to VSCodian. This moves the work out of startup. Only a note whose
vault has a root marker (`vault.rootMarkers`, `.obsidian` by default) is warmed:
a note in a folder without one would index the whole workspace folder, so it
waits for a VSCodian panel to open it. A note outside every workspace folder has
no marker and is never warmed. Its marker check runs once per note.

## Files

- `manifest.ts`: feature switch and resource-scoped config-folder setting.
- `host.ts`: service publication, provider registration and lifecycle effects.
- `api.ts`: vault/document-scoped registry API, wire types and typed change event.
- `types-document.ts`: lossless JSON edits, built-in guards and UI/wire conversion.
- `types-registry.ts`: last-good property cache, operation queue and conflicts.
- `app-settings.ts`: the ranked `app.json` mappings and input validation.
- `core-plugin-settings.ts`: the `templates.json` mapping.
- `precedence.ts`: which keys a vault may supply when VS Code has no explicit value.
- `config-dir.ts`: independent, contained config-folder selection.
- `config-files.ts`: strict contained reads, watchers and read-only write rejection.
- `vault-config.ts`: one vault's file watchers and app/property snapshots.
- `vault-configs.ts`: caches, scope resolution, profile changes and teardown.

## Services, events and settings

Injects the host services `activeEditor`, `settings` and `workspace`, plus `vaults` and, when present, `editors`; provides `obsidianCompat`. All registry methods
take `{vaultRoot}` or `{documentUri}`. Getters return promises so scope discovery
cannot silently fall back to the active editor. `getPropertyTypes` returns an
immutable map including unknown type strings. `setPropertyType(scope, name,
wireType | null)` rejects on the current host because it cannot replace a file
conditionally; the registry is read-only.
`getObsidianOverrides` returns mapped candidates, before explicit-setting filtering.
`onDidChangeVaultConfig` returns a disposer. Consumers own subscriptions with
their context. Listens to `editor/opened`, `vault/resolved`, configuration
changes and, after the warm-up delay, active-note changes; emits `obsidianCompat/changed` with `{vaultRoot}`.

Settings: `vscodian.markdown.plugins.obsidianCompat.enabled` (true) and
`vscodian.markdown.obsidianCompat.configFolder` (`.obsidian`). Core plugins keep
owning their settings. Supported `app.json` mappings, in rank order:

| Obsidian | VSCodian |
| --- | --- |
| `useMarkdownLinks` | `links.useWikilinks` (inverse) |
| `newLinkFormat` | `links.newLinkFormat` |
| `attachmentFolderPath` | `files.attachmentFolder` (`/` → empty) |
| `newFileLocation` + `newFileFolderPath` | `files.newNoteFolder` (root → empty, current → `.`, folder → path) |
| `newFileTemplate` | `files.newNoteTemplate` |
| `userIgnoreFilters` | `vault.excludedFiles` (matched as Obsidian does, with no globs: `*` in an `app.json` entry is plain text) |
| `propertiesInDocument` | `properties.display` |
| `livePreview` | `editor.defaultMode` (true → livePreview, false → source) |
| `alwaysUpdateLinks` | `linkUpdates.mode` → always when true, prompt when false (invalid contributes nothing); the rename dialog's Always Update saves an explicit `always` in VS Code's settings, which wins, and `app.json` is not written |
| `useTab` | `editor.useTabs` |
| `strictLineBreaks` | `editor.strictLineBreaks` |
| `rightToLeft` | `editor.rightToLeft` |
| `foldHeading`, `foldIndent` | `folding.heading`, `folding.indent` |
| `autoPairBrackets`, `autoPairMarkdown` | `autoPair.brackets`, `autoPair.markdown` |

Each mapping applies only to its own vault, and an explicit VS Code value for the same setting wins. Booleans only: a
value of another type contributes nothing. Not mapped: `tabSize` (the help documents no tab-width setting),
`spellcheck` and `showIndentGuide` (their VSCodian switches are read from the raw configuration by `when` clauses, which
overrides do not reach), and the display keys left out by owner decision.

`templates.json` seeds the Templates plugin's settings the same way. A date format is carried over only when it
uses VSCodian's tokens (`YYYY MM DD HH mm ss`); empty strings contribute nothing.

| Obsidian | VSCodian |
| --- | --- |
| `templates.json` `folder`, `dateFormat`, `timeFormat` | `templates.folder`, `templates.dateFormat`, `templates.timeFormat` |

## Limits and differences from Obsidian

The properties plugin reads `types.json` through this service
(`properties/vault-types.ts`); types chosen in VSCodian that the registry does not
take stay in its workspace storage. Wire types
are `text`, `number`, `checkbox`, `date`, `datetime`, `multitext`, `tags`, `aliases`.
`multitext` maps to the `list` editor; `aliases` and `tags` keep their distinct
wire/UI kinds. Built-ins are guarded: tags → tags, aliases → aliases,
cssclasses → multitext. Unknown root keys and registry entries remain untouched.
An unreadable/invalid file retains the last good snapshot (empty memory if none)
and logs once per file/vault. Missing files mean inference only; service calls
never create them or their configuration directory.

The VS Code file API has no atomic compare-and-swap. A read followed by a write
or temporary-file rename can silently overwrite an external change, so the host
rejects every property-type edit before any filesystem mutation. A successful
write requires an adapter that atomically replaces the expected source or
rejects without writing; a last-minute content comparison alone is insufficient.
The registry still detects stale bases with `TypesRegistryConflict` and keeps
its snapshot when an adapter rejects. Profile changes join the previous queue
before replacing watchers. Filename selection is scoped to the vault, not notes.
Ignored-file prefixes and globs use VSCodian's existing exclusion semantics; Obsidian
regular-expression filters are not translated. Changes to `editor.defaultMode`
affect new editor views, preserving an existing view's current mode.

CSS snippets, appearance, graph configuration, hotkeys,
themes, workspace state and community plugins are outside this plugin. The
properties plugin reads `appearance.json` and the enabled CSS snippets itself
(`properties/snippets.ts`).
