# Vault

Indexes every note in a vault so that links resolve the way Obsidian resolves
them, and so that backlinks, tags, suggestions and search never scan the disk.
It is Obsidian's `MetadataCache`.

## How it works

The root-level half provides `vaults`: one `VaultIndexer` per vault, created
when the first note in that vault opens and kept for the session. An indexer
starts from the snapshot saved by the previous session, so links resolve at
once, then lists the vault, parses only notes whose time or size changed (in
a worker, one at a time) and follows file events. While a note is open, its
unsaved text replaces the file on disk. Each panel's half provides `vault`,
the shared index of its note's vault. A note opened from Git history (a
`git:` URI) has the vault of the file the URI names.

In VS Code a listing stats only the notes before it returns: their time and
size decide which parses the snapshot can reuse. The other files, most of a
code repository, are listed with `statPending` (time and size 0), so links to
them resolve at once, and their stats follow in the listing's `stats`
(`late-stats.ts`); until then a file the snapshot knows keeps its cached time
and size, and a file event reported meanwhile wins over the late stat. The
Node hosts still stat every file in the listing.

`vaults.open` opens a note at an offset or fragment through the `navigation`
host service, from its vault's root, or its own folder's for a note outside the
workspace. A note it cannot place, or a host without navigation, is logged as a
warning rather than ignored. Where the host says file names ignore case
(`VaultSystem.ignoresCase`: VS Code on Windows and macOS for `file:` URIs), a
note's URI is inside its workspace folder whatever the case of the folder part.

Link resolution follows Obsidian's `getLinkpathDest` (DESIGN §12.3). When a
file appears, disappears or is renamed, only notes whose links mention its
name are resolved again. `backlinks` reads an inverted copy of the resolved
links that the same updates keep, so a call costs the target's own backlinks.

The index resolves after every typing pause in an open note, and most pauses
change no file, link, alias, tag or property. `VaultIndex.versions` holds
counters that rise only when what a reader derives from the index may differ
(`IndexVersions`); a feature that built something from the index keeps it
while the counters it used stand still (`versionStamp` in
`src/shared/version-stamp.ts`). A feature that kept what it read from a
note's text asks `revision(path)`, which rises on every file event for the
note (whatever its time and size say), the moment its unsaved text changes in
an editor, and when the editor closes, ahead of the parse that follows. A
feature that uses a note's metadata offsets in its current text asks
`isParsedFrom(path, text)`: the index keeps the hash of the text each note's
metadata was parsed from (the parse queue's, the snapshot's), because a parse
of older text can publish after a newer edit without the revision rising.

## Files

- `api.ts`: `VaultIndex`, `Vaults`, `VaultSystem` (the VS Code side) and events.
- `host.ts`: the two plugin halves (`vaultsHost` at the root, `vaultHost` per panel).
- `registry.ts`: finds a note's vault and shares indexers; routes open documents.
- `roots.ts`: vault root discovery from root markers (DESIGN §12.1).
- `indexer.ts`: start-up, reconciliation, file events, overlays, saving.
- `keyed-timers.ts`: the indexer's named, restartable timers (overlay pauses, snapshot saves).
- `late-stats.ts`: a listing's late stats, without the files an event has reported since.
- `held-events.ts`: the file events that arrive while the first listing runs, applied after it.
- `listing-watch.ts`: the file watch the indexer starts before its first listing, with the held events; a stop drops them and no watch starts after one.
- `parse-queue.ts`: sequential parsing with overlays and hash reuse.
- `memory-index.ts`: the in-memory index behind `VaultIndex`, and its version counters.
- `file-table.ts`, `resolve.ts`, `link-text.ts`, `link-maps.ts`: files and
  `uniqueFileLookup`, link resolution, new-link text, resolved and unresolved
  links.
- `exclusion.ts`: excluded-file filters and always-ignored folders.
- `file-limit.ts`: the limit on events: a new file past it is not indexed, and the vault says so once.
- `listing-budget.ts`: how many notes and other files a listing keeps, and the limit (`FILE_LIMIT`).
- `snapshot.ts`: the persisted format, and the cached hash a listed file reuses.
- `manifest.ts`: root markers and excluded files settings.

The VS Code adapter is `src/host/vault-system.ts`; the worker is
`src/workers/vault.ts`, with its client in `src/host/vault-parser.ts`.

## Services, events and settings

- Injects `vaultSystem` (root), optionally `navigation` (root), `vaults`
  (panel) and optionally the host service `git` (panel). Provides `vaults`
  and `vault`.
- Emits `vault/changed (root, change)` and `vault/resolved (root)`.
- Settings: `lumiere.markdown.vault.rootMarkers` (default `[".obsidian"]`),
  `lumiere.markdown.vault.excludedFiles`,
  `lumiere.markdown.vault.showUnsupportedFiles` (default `false`; the vault
  indexes every file either way, and only the quick switcher reads it), and
  from `links`: `folderNote` and `newLinkFormat`.

## Limits and differences from Obsidian

- Links ignore case, as in Obsidian; an exact-case path wins.
- With the relative link format, a link to a note in the same folder (or a
  subfolder) is written `./X` when a file at the vault path `X` exists,
  because a link without `./` is looked up from the vault root first.
  Otherwise it is written `X`. What Obsidian writes in that case is not
  measured.
- Excluded files are indexed and resolvable, as in Obsidian, and flagged
  `excluded` for the features that leave them out. A filter without wildcards
  is a path prefix (Obsidian's form); globs are also accepted.
- Hidden folders and `node_modules` are never indexed. Symbolic links to
  folders are not followed.
- The watch starts before the first listing, so a file written while the
  listing runs is indexed from its event; those events apply after the listing,
  so the listing cannot undo them.
- A vault indexes at most 50,000 notes and 50,000 other files, counted apart
  so that other files never crowd notes out, and warns when it has more. The
  limit holds for file events too: a folder created or moved in is walked as
  a listing is (VS Code), and once the index holds the limit of one kind, a new
  file of that kind is not indexed. In VS Code, what `files.exclude` hides is
  neither walked nor indexed: it is read at each listing and at each file
  event, so a change reaches later events, and files already indexed only at
  the next listing (a reload).
- A note outside every workspace folder is a vault of its own folder, with no
  index, watching or saved snapshot.
- Nested vaults: a folder with a root marker inside a larger vault is its own
  vault for notes inside it; the larger vault still indexes its files.
