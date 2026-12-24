# Link updates

When a note or attachment is renamed or moved in VS Code, rewrites the links
to it in other notes. This is Obsidian's **Automatically update internal
links** setting.

## How it works

Before VS Code renames files, the plugin waits (up to five seconds) for the
vault index to parse what is queued, finds every note that links to them
(through the vault index's backlinks) or has a link the new name could catch
(by the names its links use), re-reads each note's current text and
rewrites only the path of each link. A note the index has still not parsed
when the wait ends has no backlinks yet, so its text is read too. So is a note
with a YAML escape (`\"`, `''`) in a property link, since the index holds the
escaped text and the rewrite works on the unescaped one. Every
`.canvas` file in the vault is read as well. Reading those files has one
20-second budget, shared by the prompt's count and the rewrite (which reuses
the count's reads), to stay inside VS Code's rename timeout; a message names
any file left unread, or that failed to read or parse, also when the prompt
is skipped because nothing else changes. In a canvas, a file
node's path follows the renamed file and a text node's Markdown links are
rewritten as a note's, from the canvas's path, and the canvas is written
back as Obsidian writes it (`JSON.stringify` with its own indentation). In
notes, a wikilink stays a wikilink, a Markdown
link stays a Markdown link, and `#subpaths`, aliases, titles, `<…>`
destinations and a table row's escaped `\|` are kept. A property value is a
link only when it is wholly one (see the vault's README): one inside other
text is left alone, as Obsidian leaves it. The new link is escaped for the
value's quoting (`'` doubled in single quotes, `"` escaped in double quotes),
so the note's YAML stays valid. The path is written in
the new-link format (`src/shared/link-path.ts`; a Markdown link's keeps `.md`,
and `absolute` starts it with `/`), and a link that had a leading `/` keeps it
in every format. A rewritten Markdown destination and its heading or block are
percent-encoded only where a raw character would break the link
(`@workshop/agents/link-destination`); a link whose path stays is not rewritten
only to encode it differently. A note renamed to a name a wikilink cannot spell (a `#`, `|`,
`]]` or a trailing `]`) gets Markdown links instead, with the alias as their text and
the destination percent-encoded, so no link is left naming another file.
A link that opened a folder note by its folder's name
(`[[Projects]]`) keeps naming the folder, by its new name or path, when the
folder is renamed.
As in Obsidian, text that only showed the renamed file's
name follows it: a Markdown link's text equal to the note's name
(`[Old](Old.md)`) or to its path when that has folders, and a wikilink alias
equal to the name when the link has folders (`[[f/Old|Old]]`). The `/` or
`./` a new destination starts with is not copied into the text. A rooted link
(`[x](/folder/Old.md)`, read from the vault root) to a renamed file is
rewritten to the new vault path, still rooted. VSCodian checks the proposed spelling from the new source path
in every format. If it misses the intended file, VSCodian tries the vault path
and adds a leading `/` if needed. The prompt and edits share one lazy resolver
unless the vault's file list changes while the prompt is open.

A moved note's own links are rewritten only when their text would name another
file, or none, from the note's new path: each is read there, in the vault as the
rename leaves it, with the resolution the index uses (`resolverFor`). So a `./`
or `../` link that points elsewhere from the new folder is rewritten, and so is
a folder-qualified or bare-name link that another folder's file now answers (an
`assets/image.png` link when the new folder has its own `assets/image.png`). A
rooted, vault-path (`folder/Old.md`) or bare-name link that still names its
file keeps its text, and so does a `../` link whose `..` above the vault root is
dropped to the same file, as in Obsidian. A folder-qualified link can still
reach its file by path suffix after a move. Likewise, in a note that
stays put, a link to a file that was not renamed is lengthened when the
renamed file's new name would catch it (`[[Plan]]` for `Plans/Plan.md`
becomes `[[Plans/Plan]]` when `Draft.md` is renamed to a root `Plan.md`), as
in Obsidian; only links by a new file or folder name are resolved again. The
directory links `.`, `..`, `./`
and `../` name no file and stay untouched. Folder renames cover every file
inside. A link whose text
would come out the same (a note moved to another folder and linked by its
name) is neither counted in the prompt nor edited, so a move that changes no
link's text does not ask. By default it asks
first, matching Obsidian's `alwaysUpdateLinks: false` (Update Links, Always
Update or Don't Update). `always` rewrites without asking and `never` leaves
links untouched. Always Update updates the links now and saves `always` in
the note's workspace folder settings (the workspace's when the note is in no
folder), so it stays with that vault as Obsidian's `app.json` does and other
vaults still ask. If the save fails (a settings file with errors), the links
are still updated and an error says why. An explicit value wins over
`.obsidian/app.json`'s `alwaysUpdateLinks`, which the Obsidian compatibility
plugin reads (false is `prompt`, true is `always`) and VSCodian never writes.
It counts the notes from the index's parsed links so that asking reads and rewrites
nothing (except the files read for the reasons above, which are counted from
their current text),
and builds the edits once, after the answer, so text typed while the dialog is
open is what gets rewritten. The edits are applied together with the rename, so
one undo reverts them.

Each file's edits carry the text they were computed from. When VS Code
runs the rename, a note whose text has changed since (typed in while the
prompt or the scan ran) gets no edits: line and column positions from the
old text would land in the wrong place. A warning names it.

When the rename finishes, each note is brought to the text planned for it and
saved if it had no unsaved changes. A note edited after the plan was made is
left as it is; one that cannot be opened, edited or saved is retried for 30
seconds. A message names the notes whose links were not updated, and one
failing note does not stop the others.

## Rename Heading

Rename Heading…, in the command palette and in the note's right-click menu
on a heading line (as in Obsidian's editor menu), renames the heading at the
caret and updates the links to it, as Obsidian's Rename heading does: each link whose single `#subpath`
names the heading (as links resolve, so case does not matter), in the note
and in every note linking to it, keeping its path, form and alias
(`heading-rename.ts`, `rename-heading.ts`). Every canvas in the vault is read
too: a text node's links to the heading are rewritten, and a file node whose
`subpath` names it takes the new name (`canvas.ts`). The note itself is edited first;
if it changed while the name was being asked for, nothing is renamed and the
command says so. As after a file rename, a linking note is saved if it had
no unsaved changes, and one that had is left unsaved. A linking note that
cannot be updated or saved does not stop the others; a message names it.

The heading gets the name as typed. Links get the heading's text as the
note's metadata reads it, which is what they resolve against: formatting is
dropped, so `New [[Target|Alias]]` gives `#New Alias` and `[Label](url)`
gives `Label` (`renamedHeadingFragment`). They get it as Obsidian writes a
subpath, with the characters a link cannot hold (`:`, `#`, `|`, `^`, `\`,
`%%`, `[[`, `]]`) as spaces, which still reach the heading since links
match headings with punctuation read as spaces (`headingSubpath` in
`src/markdown/heading-subpath.ts`). A
Markdown link's destination is encoded as every written link is.

A name is refused, in the prompt, when a link written for it would not
name the heading as links are followed (`noteFragment`): nothing of its
text is left for a link (`#|^`, `![](a.png)`), it reads as a line range
(`L12`), or a `%` in it starts an escape (`a%41b`). A name that an earlier
heading in the note already has is taken, as in Obsidian, and links then
reach the first heading with that text, as Obsidian's do.

## Files

- `host.ts`: the rename hook, the prompt and folder expansion.
- `rewrite.ts`: the links a rename changes in one note, and their edits.
- `canvas.ts`: a `.canvas` file's file nodes and text-node links after a
  rename.
- `yaml-safe-edits.ts`: link edits escaped for the property value around them,
  and the line table that places them.
- `link-source.ts`: a link's source split around its path, and written back.
- `rename-label.ts`: the alias or link text that follows a rename.
- `wikilink-fallback.ts`: which names a wikilink cannot spell, and the
  Markdown link written for them.
- `manifest.ts`: the plugin's switch and `mode` setting.

## Services, events and settings

- Injects the host services `hostDocuments`, `dialogs` and `settings`, plus `vaults`.
- Settings: `vscodian.markdown.linkUpdates.mode` (`prompt`, `always`,
  `never`), `vscodian.markdown.links.newLinkFormat`.

## Limits and differences from Obsidian

- Obsidian also lengthens a bare name that several files already shared when
  another joins them, though the link still opens the same file; VSCodian
  rewrites only a link that would open another file (read in Obsidian
  1.16.2).
- Only renames made in VS Code (Explorer, refactoring) are seen; a rename in
  another program looks like a delete and a create.
- The default is Obsidian's: with `alwaysUpdateLinks: false` Obsidian asks
  too. The question is VS Code's dialog, with Update Links, Always Update and
  Don't Update where Obsidian has Always update, Just once and Do not update.
  Always Update is saved per workspace folder in VS Code's settings, where
  Obsidian's `alwaysUpdateLinks` is one vault setting in `.obsidian/app.json`.
- Rename Heading asks for the new name in a prompt; Obsidian renames in
  its own prompt too. Nested subpaths (`#Parent#Heading`) are left, as in
  Obsidian.
- Where the plain path Obsidian writes would read back as another file, VSCodian
  adds what makes it name the right one: `./` before a name in the relative
  format when a root note has the same name (`./X`), and a leading `/` in a
  wikilink when a note of that name sits in the link's own folder. In Markdown
  links the absolute format always starts with `/`, which Obsidian does not
  write.
- If a moved note gains a neighbour named `X.md` that shadows the root file
  `X.md`, even the vault path is just `X.md`. VSCodian writes `/X.md` in
  shortest and absolute formats to keep the link pointing to the root file.
  This root-shadow case was not measured in Obsidian.
- Obsidian writes a Markdown destination with only spaces, backslashes and
  control characters encoded, so a parenthesis, `%` or `#` in a name can break
  it there; VSCodian encodes those too (read in Obsidian 1.16.2). A file whose
  name holds `#` or `?` is not found by Obsidian through such a link, which
  reads `%23` and `%3F` as written. Obsidian accepts a name with nothing
  left for a link and writes `[[Note#]]`; VSCodian refuses it.
- Obsidian writes a formatted name into links as typed
  (`#New Target Alias` for `New [[Target|Alias]]`); VSCodian's metadata
  reads a heading's text as shown (`New Alias`), so links get that.
- A property's link written over two lines of its value (a folded `>` text,
  say) is a link, but a rename leaves it as it was.
