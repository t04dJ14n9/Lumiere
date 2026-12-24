# Agent handoff format

VSCodian and VSCodian PDF both hand a selection to an agent with
**Copy Link for Agents**, and agents (and skills written for them) should read
one format. This file and `test/fixtures/agent-handoff-format.json` define it
once, for both products; each product's unit tests check its formatter
against the fixture.

Names are the same in both extensions: the plugin is `agentBridge`, the
service that builds and hands over the text is `AgentHandoff`, and the
command is `copyLinkForAgent`. The text is agent-agnostic plain text, in
the shape a selection takes in an agent chat: an `@` locator, a blank line,
the selection quoted with `> `, then a newline, so a paste leaves the caret
on a line of its own. A long selection is not quoted (below).

## Long selections

**Copy Link for Agents** quotes a selection of at most **1,000 characters**
(`MAX_QUOTED_LENGTH` in `src/handoff.ts`). The length is that of the text as
it would be quoted, before the `> ` marks: UTF-16 units, line endings `\n`,
trailing newlines not counted (a PDF selection is also trimmed). A longer one
is copied as its locators alone, each ended by a newline:

```text
@notes/a.md#12-48
⏎
```

```text
@papers/attention.pdf#page=3:~:text=Scaled%20dot%2Dproduct%20attention,of%20the%20values
⏎
```

- With no quote to say which passage was meant, a PDF text selection's or
  text mark's locator names it: `:~:text=start,end`, the first and last words
  on that page, as in a Copy Link for Notes link (`prefix-` or the whole
  passage where the two ends cannot tell it). A page whose passage cannot be
  told, a page past the twentieth, and a region that is not a text mark are
  the locator without it (a region keeps its `&viewrect=`). A named passage
  replaces a mark's `&viewrect=`.
- Every way the copied text reaches an agent carries the same short form:
  the clipboard, VS Code's chat prefill, Codex's attached file, Cursor's chat.
- A note that is not on disk (untitled, or **Copy Text Only**) has no link to
  stand for its text, so the text is copied whole.
- The MCP tools `get_current_note_selection` and `get_current_pdf_selection`
  return the whole selection, however long: an agent asks them for the words.

## Note selections (Markdown)

```text
@notes/a.md#12-18

> First selected line
>
> Third selected line
⏎
```

- The reference is `@` + path + `#` + line range; one line is `#12`.
- The path is relative to the only local workspace folder. In multi-root
  and remote workspaces a local file is named by its absolute path as
  written (`@/elsewhere/赠礼.md#1-2`), which agents read as it stands; a path
  with a tab or line break, `#`, `%` or a drive letter, and any other
  location, is the note's full URI (`@file:///a%23b.md#1-2`).
- A path with a space is quoted, the line range after the quotes, as Claude
  Code reads an @-mention (an unquoted one ends at the first space):
  `@"notes/My Notes/a.md"#4`, `@"/My Notes/b.md"#1-2`. Other paths are
  never quoted.
- After a blank line comes the selection, every line quoted with `> `
  (an empty line is a bare `>`), line endings normalised to `\n` and
  trailing newlines dropped; the text ends with one `\n` (`⏎` above).
- VSCodian saves the note first, so the lines are those on disk.
  VSCodian PDF's MCP tool `get_current_note_selection` returns the same text for a
  note open in VSCodian; for an unsaved note, which has no stable
  line numbers, its reference reads `notes/a.md (unsaved, lines 12-18)` (a path with a
  space quoted the same way).

## PDF selections (VSCodian PDF)

```text
@papers/attention.pdf#page=3

> Scaled dot-product attention
⏎
```

- The locator is `@` + path + `#page=N`, one line per selected page; the
  path is percent-encoded where a raw character would end it (spaces,
  `#`, parentheses: `@papers/my%20paper.pdf#page=3`). A region adds
  `&viewrect=x,y,w,h` when regions are enabled. A quoted selection has no
  `:~:text=`: the quote carries the words (only a long one's locator names
  its passage). Never `#hl-`, never PDF++ `selection=`, never RFC
  `search=`.
- After a blank line comes the selected text, quoted as in note payloads,
  then one `\n`. A page-only copy (nothing selected) or a region with no
  text is the locator alone, then `\n`.
- The text is not a Markdown link: pasted into a note it is neither
  clickable nor indexed as a PDF backlink.
- No `Source:` / `Sources:` prefix, no PDF SHA-256 line, no cite
  instruction, and no region-image path on the clipboard. File revision
  hashing stays on the MCP side.
- In the UI, Copy Link for Agents is only on the PDF webview context menu.

## Copy Link for Notes

**Copy Link for Notes** is not an agent format: it puts a quote and a
Markdown link on the clipboard, for pasting into a note, and never sends
anything to an agent chat. Both products quote as above (an empty line is a
bare `>`, no trailing newline; `blockquote` in `src/handoff.ts` for notes,
the same function in the PDF's `agent-text.ts`) and share the shape: the
quote, a blank line, the link, then one `\n`. The link's path is `/` plus the file's path in
its own workspace folder, percent-encoded where a raw character would break the
link (`src/link-destination.ts`), so VSCodian reads it
back from the vault root.

A note:

```text
> First selected line
>
> Third selected line

[Note, lines 12-18](/notes/Note.md#L12-L18)
```

One line is `[Note, line 12](/notes/Note.md#L12)`. The label is the file name
without `.md`, with `[`, `]` and `\` escaped. The fragment is the one the
note link reader takes (`noteLineFragment`), so a click selects the same lines.

A PDF page:

```text
> The selected text

[p. 4](/papers/attention.pdf#page=4)
```

One link per selected page, on one line, separated by `, `. A region adds
`&viewrect=…` when regions are enabled. With nothing selected the reading
page's link is copied alone, with no quote.

The file must be inside a workspace folder: a link cannot open anything
outside the vault that holds the note, so for a file outside every folder the
command says so and copies nothing.

## Changing the format

Change the fixture (and its `version`) and this file in the same change set,
and update both formatters: each product's `handoff-format.test.ts` checks
its own against the fixture.
