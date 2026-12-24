# Resources

Loads local notes, images, audio, video and attachment cards used by embeds and
previews, corresponding to Obsidian's vault resource access.

## How it works

Each panel owns a set of known note sources and a validated resource RPC channel.
Targets resolve through the injected vault index; URI and realpath containment
are checked before reads. A Markdown link the index does not know is looked
for on disk where a click on it looks (`shared/link-location.ts`: a leading
`/` from the vault root, `./` and `../` from the note's folder, a bare name
beside the note and then at the vault root), so a link into a hidden folder
the index skips (`/.raw/captured/page.md`, `.hidden.md`) previews and embeds
the file a click opens: the click looks in the same places in the same order
whether or not it may make a note, and only a link that names no file makes
one. A link with only a
fragment (`#Part`, `[[#Part]]`) names the note it is in, so in a hidden note
loaded by its rooted path, which the index cannot find, it resolves against
that note itself: it was loaded as a known source and is checked for
containment again. Notes use open-document text when available, preserving
unsaved edits. Successfully loaded notes become authorized sources for nested
requests. Webview URLs include modification time for cache invalidation.
The webview keeps resolved media, not note text; loads of one file that
overlap (`![[Big#A]]`, `![[Big#B]]` and a hover preview of Big) share one
request.
A link whose file the vault does not have is remembered; when the index lists
it later (a file created or renamed into place, or found while the index
catches up), the host tells the page, so its embed shows the file as in
Obsidian instead of saying it could not be found until the note is reopened.
The host also remembers the files each page loaded (the latest 1,024). When
the index says one was rewritten (on disk, or as unsaved text in another
editor), moved or removed, it tells the page, gathering a burst of changes
into one notice within 100 ms, so its embeds show the new version.

A `.base` embed needs every note's properties, tags, links and backlinks, as
Obsidian's Bases read them (`base-note.ts`): nested properties cross as
objects (8 deep, 10,000 values a note at most), tags come from the body and
then the `tags` property, links from whole-link properties and then the body,
each with its `#heading` and alias, and a note that links to itself is among
its own backlinks. A property that is one Markdown link resolves here too,
though the vault index counts only `[[...]]` in properties. Some bases
also need the vault's other files. The host keeps one snapshot of the
notes per panel, built again only after the index changed (any change, or a
resolve after silent updates and settings); excluded files are in it, marked,
so that they are no rows while links and `this` still find them.
Each base load says which version the page holds: the reply carries nothing
when that is current, only the entries that changed when it is the version
just before (the same notes in the same order), and every entry otherwise.
The page keeps its copy (`PageBaseSnapshot`) and hands each base embed the
whole list, so twenty base embeds in a note cost one snapshot, not twenty.
A fenced `base` block has no file to load: the `bases` request (the
service's `bases(source)`) answers from the same snapshot, the same way,
with the entry of the note at `source` as the base's `this`. The host
answers only for a note the page showed, as `load` does, and the note's
blocks share one request while it runs.

A base that can list or look up a file that is not a note asks for those with
`baseFiles`, naming a `FileScope` (all of them, or those of a folder or an
extension). The host keeps a second snapshot, of every file in any scope the
panel's bases asked for, versioned like the notes' and sent as columns (path,
size, the two times, backlinks, a canvas's links, and which are excluded):
30,000 files are about 2.4 MB, and a base over notes is sent none of them,
or the canvases alone when it filters on a link.

The index does not read canvases, so the host reads their links itself
(`canvas-links.ts`) before it answers a base, each file again only after it
changed.

A base's card cover, `image()` value or picture in `html()` is asked for with
`picture`: the link or path as the row's file writes it, and that file's vault
path. The host answers with the address of a picture of the vault, found as
that file's links are. The page shares one request, and what it found, among
the files of a folder that name the same picture.

A note opened from Git history (a `git:` URI) resolves its links as its file
does (`noteRevision`). Each image it shows is sent inline, as a `data:` URL
of its bytes at the note's revision; one that revision does not have keeps
the working tree's URL.

## Files

- `manifest.ts`: core plugin metadata and surfaces.
- `api.ts`: resource kind and service contracts.
- `protocol.ts`: load, bases, base files and picture request/result schemas.
- `host.ts`: service and RPC registration.
- `diff-resources.ts`: independent diff-side resolution and Git revision selection.
- `revision-image.ts`: an image's bytes at the revision of a note from Git history.
- `note-resources.ts`: known-source authorization, target containment, contained reads, kind selection and missing links.
- `base-snapshot.ts`: the panel's snapshots of the notes and of other files for base embeds.
- `canvas-links.ts`: a canvas's `file.links`, and the reading of the vault's canvases.
- `base-file-columns.ts`: files that are not notes, as they cross to the page.
- `versioned-entries.ts`: a snapshot's versions, and what a reply sends of one.
- `base-note.ts`: a note's properties, `file.tags`, `file.links` and `file.embeds` as a base reads them.
- `page-base-snapshot.ts`: the page's copy of a snapshot, completed from each reply.
- `containment.ts`: URI/realpath and virtual-symlink checks.
- `webview.ts`: validated resource RPC client.
- `note-resources.test.ts`: kind precedence, fallback and on-disk Markdown link units.

## Services, events and settings

Host injects `rpc`, the host services `hostDocuments`, `workspace` and `git`, plus `vault`; webview injects `rpc`. Provides
`resources` on both surfaces. Declares `resources/changed` (files a note shows
were rewritten): the webview drops its resolved URLs, whose `?v=` is the old
mtime. Declares `resources/found`, which the webview emits when the host's
`found` notice says a missing link resolves now; the host listens to the
index's `onDidChange` (create, rename) and `onDidResolve` for it. Declares
`resources/modified (sources)`, which the webview emits, after dropping its
resolved URLs, when the host's `changed` notice names files the page loaded
that the index's `onDidChange` (modify, rename, delete) reported. No commands
or direct user settings.
Vault configuration determines roots and resolution. The window service
`diffResources` injects `vaults` and the host services `hostDocuments`, `workspace` and `git`, plus provides contained image
resolution for standalone diff panels.

## Limits and differences from Obsidian

Only contained vault links are loadable; external URLs and unknown source notes
are rejected. In a note from Git history, links resolve against the files
there are now, so an image moved or deleted since that revision is not
found; note, media, PDF and base embeds show the working tree.
Obsidian does not resolve links into hidden folders at all;
VSCodian resolves Markdown links there, as its clicks do, but a wikilink only
through the index (a fragment-only one, naming its own note, excepted), and a file found on disk is not watched, so a page that
showed it is not told when it changes. Virtual filesystem symlinks are refused. Notes use the `.md`
extension for resource classification. An `.html` or `.htm` file is kind `html`: the
resource carries the file's address (`url`, with `?v=` its modification time) and no
text, and the embeds plugin shows it as a card that opens it in VS Code's Integrated Browser. Host authorization is rechecked before
embedded edits by consuming plugins.
