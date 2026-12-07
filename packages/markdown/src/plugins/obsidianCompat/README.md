# Obsidian Compatibility

Uses a vault's Obsidian property types, eight Files & Links/editor policies and
its Templates options in Lumiere, like Obsidian's vault configuration. This is a host-only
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
A vault's configuration is read at once when a Lumiere editor opens a note in
it, when the vault resolves, and at start for vaults already open and for the
notes of Lumiere panels already open (the plugin can start after them, when a
setting turns it on). The active tab waits: its note may be a Markdown file in
VS Code's own text editor, restored at startup with no Lumiere editor open, and
resolving its vault starts the parser worker and indexes the workspace. A few
seconds after start (`WARM_UP_DELAY_MS`) the plugin prepares the note that was
active at start and the one active then (a Lumiere panel opened in another vault
meanwhile must not leave the restored tab's vault unopened, which Choose Vault
for Graph would then omit), skipping any note it already prepared, and follows
the active tab from then on, so the vault is warm by the time a text tab is
switched to Lumiere. This moves the work out of startup; a window with a
note in the text editor still indexes its vault, and no Lumiere editor is needed
for it.

## Files

- `manifest.ts`: feature switch and resource-scoped config-folder setting.
- `host.ts`: service publication, provider registration and lifecycle effects.
- `api.ts`: vault/document-scoped registry API, wire types and typed change event.
- `types-document.ts`: lossless JSON edits, built-in guards and UI/wire conversion.
- `types-registry.ts`: last-good property cache, operation queue and conflicts.
- `app-settings.ts`: the eight ranked `app.json` mappings and input validation.
- `core-plugin-settings.ts`: the `templates.json` mapping.
- `precedence.ts`: pure detection of all explicit inspect layers.
- `config-dir.ts`: independent, contained config-folder selection.
- `config-files.ts`: strict contained reads, watchers and the property-type write refusal.
- `config-writer.ts`: the `obsidianConfigFiles` service: on-demand reads and
  watchers, and safe read-modify-write of a config file.
- `vault-config.ts`: one vault's file watchers and app/property snapshots.
- `vault-configs.ts`: caches, scope resolution, profile changes and teardown.

## Services, events and settings

Injects the host services `activeEditor`, `settings` and `workspace`, plus `vaults` and, when present, `editors`; provides `obsidianCompat` and `obsidianConfigFiles`. All registry methods
take `{vaultRoot}` or `{documentUri}`. Getters return promises so scope discovery
cannot silently fall back to the active editor. `getPropertyTypes` returns an
immutable map including unknown type strings. `setPropertyType(scope, name,
wireType | null)` rejects for now: the properties plugin falls back to its own
storage until the All Properties pane writes `types.json` through
`obsidianConfigFiles`.
`getObsidianOverrides` returns mapped candidates, before explicit-setting filtering.
`onDidChangeVaultConfig` returns a disposer. Consumers own subscriptions with
their context. Listens to `editor/opened`, `vault/resolved`, configuration
changes and, after the warm-up delay, active-note changes; emits `obsidianCompat/changed` with `{vaultRoot}`.

Settings: `lumiere.markdown.plugins.obsidianCompat.enabled` (true) and
`lumiere.markdown.obsidianCompat.configFolder` (`.obsidian`). Core plugins keep
owning their settings. Supported `app.json` mappings, in rank order:

| Obsidian | Lumiere |
| --- | --- |
| `useMarkdownLinks` | `links.useWikilinks` (inverse) |
| `newLinkFormat` | `links.newLinkFormat` |
| `attachmentFolderPath` | `files.attachmentFolder` (`/` → empty) |
| `newFileLocation` + `newFileFolderPath` | `files.newNoteFolder` (root → empty, current → `.`, folder → path) |
| `userIgnoreFilters` | `vault.excludedFiles` |
| `propertiesInDocument` | `properties.display` |
| `livePreview` | `editor.defaultMode` (true → livePreview, false → source) |
| `alwaysUpdateLinks` | `linkUpdates.mode` → always when true, prompt when false (invalid contributes nothing); the rename dialog's Always Update saves an explicit `always` in VS Code's settings, which wins, and `app.json` is not written |

`templates.json` seeds the Templates plugin's settings the same way. A date format is carried over only when it
uses Lumiere's tokens (`YYYY MM DD HH mm ss`); empty strings contribute nothing.

| Obsidian | Lumiere |
| --- | --- |
| `templates.json` `folder`, `dateFormat`, `timeFormat` | `templates.folder`, `templates.dateFormat`, `templates.timeFormat` |

`obsidianConfigFiles` takes a vault root and a file name (`types.json`,
`app.json`, `templates.json`, `bookmarks.json`). `read` and `watch` touch the
file only when called. `update(vaultRoot, file, mutate, {create})` re-reads the
file, applies `mutate` (the parsed JSON, undefined when missing, in; the whole
value to write out), writes a temporary file in the config folder and renames it
over the original. If the file's modification time or size changed in between,
it runs once more, then rejects with a localized message. Updates to one file
are serialized; the config folder is created only with `create: true`. It
reaches the root without resolving a vault, so it starts no indexing.

## Limits and differences from Obsidian

The properties plugin reads `types.json` through this service
(`properties/vault-types.ts`); types chosen in Lumiere that the registry does not
take stay in its workspace storage. Wire types
are `text`, `number`, `checkbox`, `date`, `datetime`, `multitext`, `tags`, `aliases`.
`multitext` maps to the `list` editor; `aliases` and `tags` keep their distinct
wire/UI kinds. Built-ins are guarded: tags → tags, aliases → aliases,
cssclasses → multitext. Unknown root keys and registry entries remain untouched.
An unreadable/invalid file retains the last good snapshot (empty memory if none)
and logs once per file/vault. Missing files mean inference only; service calls
never create them or their configuration directory.

The host has no compare-and-swap, so `update` narrows the race to the moment
between its last check (mtime, size and text) and the rename; a write by
another program or another Lumiere window then, or a running Obsidian saving
its in-memory copy later, still wins. The new file gets default permissions. The temporary
file and rename need the host's `version` and `replace` (local files); without
them `update` rejects before writing. The JSON is two-space with no final
newline, believed to match Obsidian but not checked against a file it wrote.
The registry still detects stale bases with `TypesRegistryConflict` and keeps
its snapshot when a write rejects. Profile changes join the previous queue
before replacing watchers. Filename selection is scoped to the vault, not notes.
Ignored-file prefixes and globs use Lumiere's existing exclusion semantics; Obsidian
regular-expression filters are not translated. Changes to `editor.defaultMode`
affect new editor views, preserving an existing view's current mode.

CSS snippets, appearance, graph configuration, hotkeys,
themes, workspace state and community plugins are outside this plugin. The
properties plugin reads `appearance.json` and the enabled CSS snippets itself
(`properties/snippets.ts`).
