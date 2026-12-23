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
possible; mixed content predicates read one coherent current text snapshot. Per-document parse errors are
counted; a document past its deadline is skipped and named, and the search goes on
in a fresh worker (ten skips end the search); cancellation terminates the worker. Index resolution refreshes
live subscriptions once it has been quiet for a second (it resolves after every
typing pause), and a block keeps its results until the new ones arrive. Result links use encoded relative paths and normal navigation.

## Files

- `manifest.ts`: enablement and surfaces.
- `protocol.ts`: query, response and change-notification schemas.
- `worker-protocol.ts`: validated worker startup, submissions and replies.
- `runner.ts`: worker startup, deadlines, pending requests and termination.
- `query.ts`: indexed file eligibility, cached metadata/live reads and result ordering.
- `read-ahead.ts`: bounded, in-order read-ahead of the notes a query evaluates.
- `match-lines.ts`: content-needle scan for Obsidian-style match-line snippets (run in the worker: it runs user regexes).
- `open.ts`: resolve result path to vault open (offset / beside).
- `../../markdown/search/plan.ts`: scope-aware content/metadata requirements.
- `host.ts`: RPC handlers and index change notification.
- `client.ts`: subscriptions, refresh generations and cancellation.
- `blocks.ts`: accessible status, refresh button, result links and clickable match lines.
- `webview.ts`: query renderer and rendered-fence ownership.
- `../../workers/search.ts`, `search-worker.ts`: isolated query compilation, evaluation and match lines.
- `search.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Host injects `rpc`, `vault`, `vaults` and the host service `extensions`;
webview injects `editor`, `rpc`, `render` and `livePreview`. Provides no
service. Listens to `render/fence` and the index's resolution subscription.
The `search/changed` RPC notification refreshes active queries.
`vscodian.markdown.plugins.search.enabled` defaults to true. No commands.

## Limits and differences from Obsidian

Uses the documented pure search grammar; no Dataview scripting. As in Obsidian,
words and phrases ignore accents (`resume` finds `Résumé`; regular expressions
and tags do not),
a word matches inside longer words, and a quoted phrase in a note's text starts
and ends on a word boundary (Chinese, Japanese and Korean text has none). Worker startup
has a 15-second deadline and each document has a 5-second evaluation deadline.
A document past its deadline is skipped and named (the search does not stop), and
a failed worker affects its query only, and the block keeps listing what it found
before the failure. A search stops at 1000 matching notes and says so; the notes
after its last match are not searched. Results reflect the index's eligible files
and unsaved text available through the host. Large vault searches may be slow:
the query has no RPC deadline (refresh or disposal cancels it), up to eight notes
are read ahead of the one being evaluated, and
new matches stream over RPC (throttled) and are appended while the query runs, then the
final sorted set replaces them. Excluded files are omitted. Content hits nest up to
25 match lines per file (highlighted substring, truncated around the hit); file /
path / tag / property-only queries stay path-only. Match rows call `search/open` with the vault path and content offset (Cmd/Ctrl+Alt opens beside). File titles still use relative href links. No Dataview.

Obsidian's search pane is not provided: VS Code's Find in Files covers
text, regex and folder searches, and a `query` block runs this syntax over
the vault. A tag clicked in the Tags view opens a quick pick of its notes.
