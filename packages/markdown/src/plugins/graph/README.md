# Vault Graph

Draws a vault's notes as a directed graph in its own panel, similar to
Obsidian's graph view, and the active note's neighbourhood in the Local Graph
pane, as Obsidian's local graph.

## How it works

**Open Vault Graph** draws the active note's vault. With no active note it
uses the only open vault, or asks which one. **Choose Vault for Graph** always
asks. An open panel keeps its vault; once closed, the next opening takes the
note then in front again, with no filters. The host builds a graph from every
Markdown note, `.canvas` and `.base` file in the vault (the last two labelled
with their extension, as in Obsidian; files in Excluded files are left out of
both graphs, except the note a local graph is drawn around) and
aggregates body links, note embeds and frontmatter wikilinks. A link that
names no file is a dot too, a missing note, as in Obsidian: one dot for each
link path as written, without `.md` and `#…` (`[[Gone]]` and `[[gone]]` are
two, `[[Gone]]` and `[x](Gone.md)` one), labelled with its last part and drawn
in the theme's muted text colour at half strength. A worker lays
the drawing out. The panel reads the worker script from the extension and
starts it from a blob URL, which a webview is allowed to do. Filters narrow
the drawing by type, tag, folder and text. A missing note has none of these
and its name is not searched: it stays while a note that passes links to it.
**Existing files only** (off by default) hides the missing notes. **Orphans**
(on by default, as Obsidian's `showOrphans`) when off hides the dots with no
line in what the other filters leave. Filtering and
later edits keep coordinates; a large change waits for **Re-layout**. A change
in the vault also leaves the drawing where it is on screen (only a view or
filter change fits it to the pane again): a renamed note's dot keeps its place
(the host sends the renames, numbered, and the page applies each once), as does
a note just made from its missing dot or a deleted one still linked. A new
note starts next to what it links, and one that links nothing kept starts just
outside the drawing, with what only it links.
Clicking a node asks the host to open that note; a Ctrl, Cmd or middle click
opens it in a tab of its own; a press that moves 5 px or more is a drag and
opens nothing. Clicking a missing note creates it first, as a
click on a missing link does (`navigation.resolve` with `create`), from the
vault root: `[[folder/Gone]]` there, a bare name where new notes go. It asks
for the note file (`Gone.md`), as Outgoing Links does, so a folder of that name
is not shown instead. The host
checks the scope, the snapshot generation and that the id is still in the
drawing. The generation is
that of the last drawing sent, so a click still opens while a refresh waits for
the vault. A vault event draws again only when the graph's own inputs changed
(the index's `files`, `paths`, `links` and `properties` counters): a typing pause
that saves nothing moves none of them, a save moves `files`. A hidden panel draws
nothing until it is shown. A changed setting, a view change and a click always
draw a visible one. A global graph refused for its note count, with **Orphans** on, resolves no links.

The **Local Graph** pane is a webview view in the VSCodian container
(`local-session.ts`). The plugin starts with the window, not with the first
VSCodian editor, so a pane restored expanded has its provider; starting only
registers it. Nothing is built until the pane is shown and its page says
`ready`; every new page (VS Code destroys a hidden one) gets the whole drawing,
and after that a drawing equal to the one on screen is not sent, and keeps
its generation, so clicks still open. The pane follows the note in front: a
note switch, a hide or a close takes ownership of the drawing in progress, so
one that waited for the vault is dropped. The neighbourhood
(`neighbourhood.ts`) is a breadth-first search over the index's
`resolvedLinks`, `unresolvedLinks` and `backlinks` (the vault keeps backlinks
inverted as links resolve), so it costs the neighbourhood, never the vault. A
vault event redraws only when the index's `paths`, `links`, `tags` or
`properties` counters moved, so a typing pause in prose does nothing, and a
hidden pane does nothing at all. The page owns its Filters (kept in its webview
state, as Obsidian keeps them per leaf in `workspace.json`); the host keeps
them for the window and never overwrites them from a drawing.

Edges, on the triangle A → B → C → A drawn around A (unverified against
Obsidian): each hop follows the enabled directions from the nodes the last hop
reached and draws the links it followed; **Neighbor links** adds every other
link among the nodes reached.

| Depth | Incoming | Outgoing | Neighbor | Nodes | Edges |
| --- | --- | --- | --- | --- | --- |
| 1 | on | on | off | A, B, C | A → B, C → A |
| 1 | on | on | on | A, B, C | A → B, B → C, C → A |
| 1 | off | on | off or on | A, B | A → B |
| 1 | on | off | off | A, C | C → A |
| 2 | off | on | off | A, B, C | A → B, B → C |
| 2 | off | on | on | A, B, C | all three |

## Files

- `manifest.ts`: caps, mode, depth, color and the two commands.
- `protocol.ts`: snapshot, view, ready and open RPC.
- `project.ts`: directed note graph, each node named by its file as in
  Obsidian, with description, `type`, tags and the `title` property (for the
  text filter) from frontmatter, and one node per missing link target.
- `steps.ts`: long host work in pieces.
- `renames.ts`: the renames a drawing carries, numbered.
- `columns.ts`: the panel's drawing as it is sent.
- `filters.ts`: facet filters and the local neighbourhood.
- `admission.ts`: hard caps on nodes, edges and payload bytes.
- `view.ts`: color, legend and the drawn view.
- `facets.ts`: unfiltered type, tag and folder choices.
- `open-dot.ts`: what a click on a dot opens, or creates.
- `scope.ts`: which vault to use, with no workspace-folder guess.
- `choose.ts`: the picker around that decision.
- `collect.ts`: the vault's notes and indexing completeness.
- `built-from.ts`: what the drawing on screen was built from, to tell an unchanged vault.
- `snapshot.ts`: the payload the panel is allowed to receive.
- `settings.ts`: clamped window settings.
- `inspect.ts`: the panel's one Inspect view, as the window's layout record sees it.
- `session.ts`: one panel, its endpoint and rebuilds.
- `host.ts`: commands and vault listeners.
- `html.ts`: the panel and pane document and its content security policy.
- `depth.ts`: the depth range, 1–5 from 1.
- `local-options.ts`: the pane's Filters and their defaults.
- `local-protocol.ts`: the pane's ready, options, open and snapshot RPC.
- `neighbourhood.ts`: the local search over one note's links, and which files
  are dots of their own.
- `local-snapshot.ts`: the pane's drawing: filters, caps and colours by role.
- `local-session.ts`: the pane, its page, note following and redraws.
- `project.test.ts`, `scope.test.ts`, `snapshot.test.ts`: builder, scope and admission.
- `neighbourhood.test.ts`, `depth.test.ts`: the triangle table and the depth range.

The panel and pane scripts and the layout worker live in `src/webview/graph/`
(`panel.ts`, `local.ts`) and are not part of the editor bundle. The panel's page answers the host's size questions
(`src/webview/ui/view-size.ts`).

While the graph panel is open, VS Code's primary and secondary side bars and
panel are closed, so the graph has the window's room. The session reports the
panel as an Inspect view when its page first says `ready` (a page that is ready
again, because the panel was hidden and shown, is the same view) and ends it
when the panel is disposed; the parts that were open come back then. The
record is shared with the notes' Inspect dialogs, so the parts open when the
last view finishes ([Inspect layout](../inspectLayout/README.md)). The panel is
gone by then, so its reopening is not measured: it opens each part with a
command that leaves an open part open.

## Services, events and settings

Injects the host services `hostCommands`, `dialogs`, `views`, `activeEditor`,
`navigation` and `settings`, and `vaults` and `inspectLayout`. Provides nothing. Listens to `vault/changed` and
`vault/resolved`. Commands are `vscodian.markdown.graph.open` and
`vscodian.markdown.graph.chooseVault` (vault picker) and
`vscodian.markdown.graph.openLocal` (reveals the `vscodian.markdown.localGraph`
pane). Settings:
`vscodian.markdown.graph.maxNodes` (20000), `maxEdges` (100000), `defaultMode`
(`global`), `localDepth` (1, from 1 to 5) and `colorBy` (`type`).

## Limits and differences from Obsidian

The graph scope is one whole vault. Edges are directed and come from body
links, note embeds and frontmatter wikilinks. Coloring and filtering by
`type` read the frontmatter `type` property; Obsidian has no such option.
Caps are hard: 20,000 dots, 100,000 lines and 8 MB. The Local Graph pane stops
at 2,000 dots and 20,000 lines: it builds its drawing in one go on each note
switch, which at 20,000 dots took several hundred milliseconds. A larger graph
is refused with how to narrow it, not sampled; Obsidian has no limit. There is
no 3D view, saved layout or trust badge, and no "only orphans" view. Layout is
a bounded `d3-force` simulation (link, many-body, collision and centre forces,
a tick budget that grows with the drawing and then caps) in a worker that stops
while the panel is hidden and when the panel closes; a page restored in the
middle of it runs it again. Past 2000 dots it runs 100 ticks with coarser
repulsion and no collision pass, so dots may overlap. The worker is built as
one file, without shared chunks, because a worker started from a blob URL
cannot import one. The first drawing is the seed placement (the open note at
the centre, its neighbours spread around it; past 2000 new dots, a spiral in
breadth-first order), so nothing waits for the simulation.

For large vaults the panel's message is in columns (`columns.ts`: ids, colors,
and lines as places in the id list), the host resolves links in slices of a
few milliseconds, and positions cross between the page and the worker as one
`Float32Array`.

A dot's radius is Obsidian's (3 × √(links + 1), between 8 and 30, where
links counts the neighbours it links to and those that link it, and two for a
link to itself) at half,
since Obsidian counts physical pixels; past 500 dots all shrink, as zooming
out to fit does there. A hovered dot turns the accent colour and gets a ring,
and the rest fade to 20%; past 5000 dots nothing fades, since restyling every
dot takes a tenth of a second and more on each move, and its neighbours turn
the accent colour instead. Otherwise the drawing follows Obsidian's look rather than its
numbers: labels centred below their dots and cut at 18 characters (the
hovered note's is whole), labels that fade in as you zoom (a crowded graph
names only its hubs at first, and a local graph the note in the middle too;
past about 6,000 dots even hubs are too small to be named until you zoom in),
quiet edges with no arrows,
and hovering a note dims everything but it, its neighbours and their links.
Obsidian's Display and Forces sliders are not offered. Unlike Obsidian, a
hovered dot's label does not move down, fades are not gradual, a dot cannot be
dragged (a drag on one pans), the links written inside a canvas are not lines,
and the vault graph has no groups, arrows, search syntax or `graph.json`.
`src/webview/graph/` holds the decisions in `style.ts` and `placement.ts` (pure, unit tested; with
`placement-many.ts` for thousands of new dots and `placement-links.ts` for what
both seedings share),
the theme and Sigma wiring in `look.ts`, the simulation in `layout-worker.ts`
and the page's end of it in `layout-run.ts`.

The Local Graph pane: tag and missing nodes are where a search stops, so
notes sharing a tag are not reached through it (Obsidian may reach them).
Search matches file names and paths, not Obsidian's search syntax. Clicking a
tag does nothing (Obsidian searches it). Groups, Display, Forces and Animate are absent. Obsidian's defaults,
range, edge rule and where it keeps the options are recalled from 1.15, not
measured (PARITY.md). The filters are not written to `.obsidian`.
