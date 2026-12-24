# Search

Shows matching vault files inside fenced `query` blocks, corresponding to
Obsidian's embedded search results. There is no search pane: VS Code's Find
in Files searches the workspace, and the Tags view lists a tag's notes.

## How it works

A query-specific block renderer precedes generic code blocks. Each rendered fence
owns an RPC subscription; refresh, source exposure and disposal cancel old work.
The host lists eligible indexed files, reads current text through the shared
vault service, and sends each document to a worker. A conservative query plan
uses indexed tags/properties and file paths without reading note content when
possible; mixed content predicates read one coherent current text snapshot, and
a note that matches on indexed tags is read for its rows. Per-document parse errors are
counted; a document past its deadline is skipped and named, and the search goes on
in a fresh worker (ten skips end the search); cancellation terminates the worker. Index resolution refreshes
live subscriptions once it has been quiet for a second (it resolves after every
typing pause), and a block keeps its results until the new ones arrive.

One evaluator answers both whether a document matches and where. The worker asks
it first whether, and only for a match asks again for the places; the rows, the
count and the header's marks are all made from those places.

## Results

A file's header has its name (without `.md`), the count of its matches and, when
it has rows, an arrow that folds them away (Ctrl/Cmd-click: every file's in the
block, those that arrive later too). The folder is in the tooltip, and shown when
two results have the same name. A match in the name is marked there; a `path:`
match shows the whole path. Results are ordered by name without the extension,
then by path.

Rows are only from what satisfied the query:

- A line holding a match, with every occurrence marked, at most 100 characters
  to each side of it (`...` where cut). Matches close together share a row.
- With `line:`, `block:` and `section:`, only lines of the lines, blocks and
  sections that hold all the terms. A `section:` inside a `section:` looks in
  the sections of the headings under the outer one's.
- With `task:`, `task-todo:` and `task-done:`, lines of the matching items, each
  being all of its list item but the sub-lists; `task-todo:""` gives each open
  task's first line.
- A tag in the text gives its line; one in the frontmatter `tags`, a `tags:` row.
- A property term gives a `name: value` row, the matches in the value marked.
  A list inside a list, as an unquoted `[[link]]` is, is written as its items.
  An exclusion works beside a word (`[status:draft -old]`); a value of only
  exclusions finds nothing.
- `file:`, `path:`, exclusions and matches in the name give no row. Neither do
  `""`, `line:""` and `content:""`, which list every file, images among them.

A click on a row opens the note at its first match, or at the property's line; a
click anywhere on a header but its arrow opens it at the first of these.
Ctrl/Cmd-click and a middle click open a new tab, with Alt the group beside; rows
and names take Enter. A screen reader hears the file in each arrow's name and in
the group around a file's rows.

## Files

- `manifest.ts`: enablement and surfaces.
- `protocol.ts`: query, result, row, open and change-notification schemas.
- `worker-protocol.ts`: validated worker startup, submissions and replies.
- `runner.ts`: worker startup, deadlines, pending requests and termination.
- `query.ts`: indexed file eligibility, cached metadata/live reads, row limit and result ordering.
- `read-ahead.ts`: bounded, in-order read-ahead of the notes a query evaluates.
- `match-lines.ts`: rows, count and header marks from the places of a match (run in the worker).
- `open.ts`: resolve a result to a vault open call, and a property to its line.
- `limits.ts`: the limits on results, skipped notes and rows.
- `../../markdown/search/`: the query syntax and its evaluator. `evaluate.ts`
  answers and collects (`places.ts`), with `compare.ts` (one term against one
  text), `property-terms.ts`, `structure.ts` (blocks, sections, tasks),
  `note-content.ts` and `plan.ts` (whether content or metadata is needed).
- `host.ts`: RPC handlers and index change notification.
- `client.ts`: subscriptions, refresh generations and cancellation.
- `blocks.ts`: the block's header, refresh button and status line.
- `results.ts`: the result list: headers, rows, folding and clicks.
- `webview.ts`: query renderer and rendered-fence ownership.
- `../../workers/search.ts`, `search-worker.ts`: isolated query compilation and evaluation.
- `search.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Host injects `rpc`, `vault`, `vaults` and the host service `extensions`;
webview injects `editor`, `rpc`, `render` and `livePreview`. Provides no
service. Listens to `render/fence` and the index's resolution subscription.
The `search/changed` RPC notification refreshes active queries.
`vscodian.markdown.plugins.search.enabled` defaults to true. No commands.

## Limits and differences from Obsidian

The rules above follow Obsidian 1.16.2's `query` blocks (read in Obsidian
1.16.2). Words and phrases ignore accents (`resume` finds `Résumé`, `lodz`
finds `Łódź`; regular expressions and tags do not), a word matches inside longer
words, and a quoted phrase in a note's text starts and ends on a word boundary
(Chinese, Japanese and Korean text has none). A regular expression that matches
only nothing (`/^$/`) matches no note. Of a canvas, the file's name and its text
cards are searched, card by card.
No Dataview. For `block:`, what a list item holds after its sub-items (a
paragraph, a code block) is a block of its own.

Differences: rows have no "Show more context" chevrons; a click flashes from
the row's first match to the end of its line, not each match, and opens a
property row at its line without focusing the property; a canvas row opens the canvas without selecting the card;
an invalid query shows its error; `name:value` is accepted as a property term,
and `>=`, `<=` and `=` compare numbers. The heading is the query's text with a
Refresh button.

Worker startup has a 15-second deadline and each document has a 5-second
evaluation deadline. A document past its deadline is skipped and named (the
search does not stop), and a failed worker affects its query only, and the block
keeps listing what it found before the failure. A search stops at 1000 matching
notes and says so; the notes after its last match are not searched. One note
shows at most 1000 rows and one search 10,000; a result says how many of its
rows were left out. A row or property value is cut at 10,000 characters. Results
reflect the index's eligible files and unsaved text available through the host.
Large vault searches may be slow: the query has no RPC deadline (refresh or
disposal cancels it), up to eight notes are read ahead of the one being
evaluated, and new matches stream over RPC (throttled) and are appended while the
query runs, then the final sorted set replaces them. Excluded files are omitted.

Obsidian's search pane is not provided: VS Code's Find in Files covers
text, regex and folder searches, and a `query` block runs this syntax over
the vault. A tag clicked in the Tags view opens a quick pick of its notes.
