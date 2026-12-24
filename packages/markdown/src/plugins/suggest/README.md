# Suggestions

Completes note links, aliases, headings, block references and tags as you type,
corresponding to Obsidian's EditorSuggest lists. The note, heading and block
lists also open in the destination of a Markdown link (`[text](`).

## How it works

Links and Tags own trigger handlers on a typed bail event. The framework skips
literal code/frontmatter for links (tags still open there, as in Obsidian),
requests ranked candidates over validated RPC, and
installs CodeMirror completion keys in the suggestion priority slot. The host
caches candidates by file, invalidates on index changes, materializes only 50
link texts and honors source feature switches. Accepting a link reuses closing
brackets. A note or file (not an image) whose link needs folders gets its name as
display text (`[[a/Meeting|Meeting]]`), as in Obsidian; Tab leaves that text
selected, in a link it closes. In a table row the `|` is written `\|`. A heading is written from its line, marks
and link syntax included, as Obsidian writes it and matches it; the characters
a link cannot carry, such as `#` and `|`, become spaces
(`src/markdown/heading-subpath.ts`). Picked inside an existing `[[…]]`, a suggestion
replaces the rest of the old target, `#heading` included, and keeps its
`|alias` (a Markdown link takes it only as a block's text, which is otherwise
empty). Aborted requests and plugin disposal cancel pending work. Typing opens
suggestions; so does an edit marked `input.autocomplete`, as Insert Wikilink,
Insert Embed and Insert Tag mark theirs, so their list opens at once, as in
Obsidian. Deleting where a link or tag is being typed opens it again, as in
Obsidian, even after it was closed.

`[[Note#^` and `[[Note^` offer every block of the note, as Obsidian 1.14
does (`src/markdown/metadata/note-blocks.ts`): headings, paragraphs, each list
item, quotes and callouts, code, tables, math and footnote definitions. A
block without an id gets one when picked, six hex digits, as in Obsidian: after
a space at the end of a paragraph, list item or footnote, or on a line of its
own after any other block, in this note or in the other one (if the text
there has not changed). When the id cannot be written, no link to a block
without an id is left. In the other note (it changed since the list was made,
is excluded or read-only, or VS Code refuses the edit) the link goes to the
note without `#^id`; in this one (its text moved since the list was made) no
link is inserted. Either way a message says why. `[[^^` does the same across
the vault, as Obsidian 1.15.0 does: it reads every note once (16 at a time,
kept until the note changes; a query cancelled by the next keystroke leaves
the rest for it, offering what is read so far) and leaves out the block the
caret is in.

`[[paper.pdf#` offers the PDF's bookmarks, as Obsidian offers a note's
headings. Picking one writes the page and its title:
`[[paper.pdf#page=5|Methods]]`, or `[Methods](paper.pdf#page=5)` with
`links.useWikilinks` off. VSCodian and VSCodian PDF already open `paper.pdf#page=5`
at that page. The bookmarks come from the injected `pdfOutlines` service;
before a bookmark list is ranked, `prepare()` asks for it, as it reads a note
for `[[Note#^`.

Inside a Markdown link's parentheses (`[text](`, `![alt](`) the same lists
open, from the same index and ranking: `[text](pro` offers notes,
`[text](progress.md#Ent` that file's headings, `[text](progress.md#^` its
blocks, and `[text](#` this note's headings. The text typed is read decoded
(`Target%20Note.md#Second%20Se` asks for `Target Note.md` and `Second Se`). The
file is found as following the link finds it (`destination.ts`: a bare name
beside the note, then at the vault root; `./` and `../` from the note's
folder; a leading `/` from the vault root), so in a vault where every project
folder has a `progress.md`, `progress.md#` lists the headings of the one
beside the note. A path no file has is resolved as the vault resolves any
Markdown link, which also finds a path written without `.md`. Because the
link text is typed already, accepting inserts only the
destination (`progress.md`, `Target%20Note.md`) or the
fragment after `#` (a heading as `Second%20%28draft%29%20thing`, the encoding
a converted `[[Note#Heading]]` carries, a block's id after `#^`, a PDF's
`page=5`), whatever `links.useWikilinks` says, and finishes with `)`, reusing
the one after the caret. A path is completed the way it was begun: from the
vault root after a typed `/`, from the note's folder after `./` or `../`, else
in the New link format. A destination that
begins with a scheme (`https:`, `mailto:`), holds a space (a title may follow)
or `<`, or sits in code or frontmatter opens nothing.

With `links.useWikilinks` off, a suggestion picked after `[[` replaces the whole
`[[…]]` with a Markdown link, as Obsidian writes it (read in Obsidian 1.16.2):

- The text is the file's name without extension, the alias picked, a heading's
  line as written, or nothing for a block, with the caret between the brackets.
  A `|name` typed after the caret is used only where the text would be empty.
  A heading's line gets a backslash only where the link would break without one
  (a bracket, a `|`, what would make a bare address a link of its own); code,
  math and existing escapes stay, and a heading that holds a link or wikilink
  shows its plain text, as a link cannot hold another.
- The path follows `links.newLinkFormat`, with a note's `.md`, and `absolute`
  starts with `/` (`src/shared/link-path.ts`). A heading or block of the note
  itself is only its `#` part. A path typed by hand before `#` (`[[Plan#Nex`)
  is kept, `.md` added. A missing note keeps its name as written elsewhere.
- Only what would break the link is percent-encoded
  (`@workshop/agents/link-destination`): letters of every script, emoji, `&`,
  `+`, `,`, `'`, `[ ]` and `{ }` stay. Obsidian reads `%23` and `%3F` as written, so
  it does not find a file whose name holds `#` or `?`; VSCodian does.
- With no match, Shift+Enter, or an alias picked after `|`, the typed `[[…`
  becomes a Markdown link of what was typed: `[[some text` gives
  `[](some%20text)`, `[[Plan|my words` gives `[my words](Plan)`. Enter leaves
  as typed only a heading that another existing note does not have; a missing
  block converts (`[[Plan#^x` gives `[](Plan#^x)`), and so does a missing
  heading of this note, under its name (`[[#Nothing` gives
  `[Nothing](#Nothing)`). A picked alias links to its own note in the New link
  format, whatever path was typed before the `|`; a typed `#heading` stays.

Link values picked in Properties are always wikilinks.

A typed `.md` (`[[progress.md`, `[text](progress.m`) still finds the note: a
query that holds a `.` is also tried against the note's path with its
extension, below the name and path matches.

In VS Code's own text editor, for notes opened there (a vault with
`"workbench.editorAssociations": {"*.md": "default"}`), typing `[[` lists the
same notes, `[[Note#` its headings, `[[Note#^` its blocks that already have an
id, and `[[Note|` the note's aliases; `[text](`
lists them for a Markdown link's destination in the same way. The window
half answers VS Code's completion provider, which the host service
`hostDocuments.registerCompletions` registers for Markdown files on disk: it
reads the trigger from the line up to the caret, asks one `SuggestionIndex`
per vault, as the panel half does, and returns the entries with where each
replaces text. Ranking and insertion are the editor's own (the Use Wikilinks
setting included), so the two lists agree. VS Code is told the list is
incomplete, so it asks again at each keystroke rather than filtering the entries
by its own rules.

A source may instead return a list it makes itself (`LocalSuggestions`, the
highlight colours after `==`), shown without asking the host; Tab does not
take its entries, as in Obsidian. Each entry builds its acceptance transaction
from the current editor state, so it can replace surrounding text as well as
insert at the caret.

Ranking is Obsidian's: the fuzzy score of `src/shared/fuzzy.ts` (checked
against Obsidian 1.14.4's own on 2,463 query and text pairs), with accent
folding (read in 1.16.2): `cafe` finds `café`, `lodz` finds `Łódź`, one half
of `ß` or `æ` is enough, and a query typed with an accent ranks text that keeps
it 0.05 higher (`src/shared/fuzzy-fold.ts`). A note matches on its
name, or on its path a point lower; an excluded note is still offered, 10
points lower. Aliases, headings and unresolved links match their own text; a
tag matches lower-cased, from every tag path in the vault (parents too),
listed by name. The unresolved link or the tag equal to what is typed is
left out only when its one use in the vault is the one being typed, so a name
written elsewhere stays in the list. A `[[` list with no match shows one row,
"No match found", which keeps the typed text and finishes the link (in
VSCodian's editor, not VS Code's text editor). A block matches when its text has every word of the query,
or its id does, which ranks first. Equal scores keep the vault's order. With
nothing typed, notes come most recently changed first.

While nothing but `#` or `^` follows `[[`, no row is selected, as in
Obsidian: Down selects the first, and Enter and Tab do nothing.

In a `[[` list, `#` takes the highlighted note or heading and `^` the
highlighted note without closing the link, adds the character and lists what
is inside, as in Obsidian; with nothing typed they are only typed. With
`links.useWikilinks` off the row is not converted yet: it leaves a
wikilink-shaped draft, its path in the New link format with `.md`
(`[[Plan.md#`, `[[Work/Plan.md^|Plan]]`), which becomes the Markdown link when
the heading or block is picked. A path holding `#`, `^`, `|`, `[` or `]`
cannot be drafted, so there the character is only typed. A nested subpath
(`[[Note#One#Sub`) lists the headings under `One` that match `Sub`.

After `|`, the list offers the target note's frontmatter aliases that match
what is typed, as in Obsidian; picking one replaces the display text. With no
match, Enter keeps the typed text and finishes the link. After an image's `|`
comes its size, so no list opens.

Tab on a nested tag completes one level past what was matched
(`#pro` to `#project/`) and lists the tags under it, as in Obsidian.

Shift+Enter in a `[[` list finishes the link with the text exactly as typed,
as in Obsidian.

## Files

- `api.ts`: caller-owned source registration and trigger event.
- `manifest.ts`: default enablement and surfaces.
- `protocol.ts`: bounded query and result schemas (the caret, for `[[^^`).
- `sources.ts`: indexed candidate groups and per-file cache invalidation.
- `block-store.ts`: every block `[[^^` read, one copy shared by the panels on a
  vault that read notes (the text editor's provider does not use it).
- `candidates.ts`: metadata candidate construction, PDF bookmarks included.
- `insertion.ts`: deferred wiki/Markdown insertion, the text and path of a
  Markdown link, and the destination-only text inside `[text](`.
- `destination.ts`: the file a Markdown link's path names, in the order
  following a link looks for it.
- `accept.ts`: the edit of an accepted suggestion, with the id of a picked block
  and the repair when the host cannot write it.
- `typed-token.ts`: leaves out the suggestion that is only the text being typed.
- `subheadings.ts`: the headings a nested subpath lists.
- `rank.ts`: Obsidian's scoring, bounded best-50 selection, and the matched characters each label marks.
- `host.ts`: per-panel RPC and source enablement checks.
- `native-host.ts`: window half for VS Code's text editor: `[[` and `[text](`
  completions over the host service `hostDocuments`, from the same index and
  ranking.
- `retarget.ts`: what accepting inside an existing wikilink replaces.
- `completion.ts`: code/frontmatter gating (tags allowed) and insertion
  transaction, closing with `]]` or a destination's `)`.
- `field.ts`: the link list and its accepted text for a field outside the note.
- `webview.ts`: source service, asynchronous completion and key priority.
- `suggest.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Provides `suggest.register` and `suggest.complete` (the link list for text
typed in a field, such as a property value); webview injects `editor` and `rpc`, host injects
`rpc`, `vault` and the host service `settings`, and optionally `vaults`,
`hostDocuments`, `dialogs` (the message when a block id is not written) and
`pdfOutlines` (`src/shared/pdf-outlines.ts`: the extension's root provides it
from VSCodian PDF; the editor host hands it to each panel). The window half injects `vaults`, the host services `settings` and
`hostDocuments`, and optionally `pdfOutlines`. Emits the
`suggest/trigger` bail event; Links and
Tags listen independently. `vscodian.markdown.plugins.suggest.enabled` defaults
to true. No palette commands or assigned verify shortcuts.

## Limits and differences from Obsidian

At most 50 results. Equal scores keep the vault's order, which is by path
here and the order the files were loaded in Obsidian, so exact ties can list
differently. First candidate construction can exceed a frame on large vaults;
warm queries reuse cached candidates. Existing indexed metadata can lag typing by the indexer's
refresh interval. The popup uses CodeMirror's UI. The first `[[^^` in a
large vault reads every note, so its list can fill in over a few keystrokes;
excluded notes are not read. The blocks read are kept once per vault, for every
panel that reads notes, about 5 KB a note; notes that leave the vault leave the
store. The text editor's provider reads none and offers only the blocks that
have an id. Obsidian 1.15.0 has no Copy link to block
command (it makes block ids only from link suggestions, Bookmark block and a
canvas card's Narrow to block), so neither does VSCodian.

PDF bookmarks are listed flat, in document order, without their nesting, and
only those that open a page of the PDF itself. They exist only where a PDF
engine does: in VS Code and Cursor, through VSCodian PDF's `pdfOutlines`;
without it `[[paper.pdf#` offers nothing. Obsidian offers no PDF bookmarks; the
`#page=N|title` form is VSCodian's.

Unresolved basename Markdown destinations (`Note`, `Note.md`) create missing
notes on click like wikilinks; relative paths (`./x`, `folder/x`) stay open-only
so source-relative lookup is preserved. VSCodian has no vault-wide `[[##`
heading list. A heading list matches what is typed against the heading's plain
text, though the link is written from its line.

A destination's lists are the `[[` lists, extended to Markdown links without
being measured against Obsidian; their trigger
(`src/markdown/link-trigger.ts`) reads only the caret's line, so link text that
runs over a line break, and an angle-bracketed destination (`[x](<My note`),
open nothing. `[[^^` and `[[Note^` have no counterpart: a block is reached with
`#^`. As in `[[`, equal scores keep the vault's order, so among notes of the
same name the one beside the note is not listed first.

Tag suggestions open inside fenced/inline code and source-mode frontmatter
(Obsidian). Link, heading, block and local (highlight) lists stay blocked in
those regions.

In VS Code's text editor only links are suggested (no tags or highlight
colours), and a block without an id is not offered, since picking it would
write an id into another file. It reads only the line before the caret, so
unlike the VSCodian editor it does not skip `[[` or `[text](` inside code or
frontmatter. Notes
outside a workspace folder get nothing, and the Links and Suggestions switches
apply as in the VSCodian editor. VS Code closes its list when nothing matches and
opens it again at the next separator (`[`, `#`, `^`, `|`, a space, …) or on
Ctrl+Space. Tab accepts like Enter, which finishes the link with `]]`, taking a
`]]` after the caret, or the `]` of it, and replaces the rest of an existing
link's target as the VSCodian editor does.

Obsidian also lists its rendered footnotes section as a block in `[[Note^`;
VSCodian does not.
