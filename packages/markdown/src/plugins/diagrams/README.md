# Diagrams

Renders Mermaid code fences as diagrams, like Obsidian's Mermaid support in
Live Preview. As in Obsidian, the diagram stays rendered on clicks and
double-clicks, including transparent gaps between nodes and the margin beside
it. Only the Inspect button opens the larger view; a double-click does not
(Obsidian's does). The Edit button reveals the source with the diagram's code
selected, as does moving the caret into the fence.

Nodes styled with `class NodeName internal-link;` (or `:::internal-link`) become
clickable internal links that open the vault note matching the node's label text
(or node ID fallback when the label is empty).

Every diagram type Mermaid bundles renders. ZenUML (`zenuml`), a Mermaid
plugin outside its bundle, does not; write it as a `sequenceDiagram`.

## How it works

The block renderer recognizes Mermaid fences and delegates display to the shared
render service. A fence listener queues the diagram, which renders as soon as
CodeMirror mounts its widget (the viewport plus a margin of about a screen), as
in Obsidian. So a reader usually meets diagrams already drawn, and their height
changes off screen, where scroll anchoring hides it. Renders run one at a time,
a frame apart, nearest the note's view first, because Mermaid keeps shared
state; a diagram scrolled past before its turn waits until it is mounted again.
While the reader scrolls, diagrams behind them wait until the scroll has been
still for 150 ms: drawing one changes the height above the view, and holding
the text still then moves the scroll position under a scroll in flight. An SVG
cache paints a source rendered before at once, keyed by source, trust and editor palette.
Queued renders capture that appearance before waiting for their frame. Strict security; HTML labels off
until Allow. Sanitized SVG, `<foreignObject>` labels kept, replaces the original fence,
and any `.internal-link` SVG nodes are wired to the `links` protocol.
Pass and plugin disposal restore the source and prevent late results from writing.

## Files

- `manifest.ts`: feature metadata, default enablement and the `zoom` setting; `manifest.test.ts`: its default and range.
- `webview.ts`: language recognition, block and fence registrations, and link opening.
- `sankey.ts` / `sankey.test.ts`: normalized Sankey node defaults through Mermaid configuration, preserving authored precedence.
- `theme.ts` / `theme.test.ts`: editor-derived defaults (flat classic look, category colors), palette identity and theme-change observation.
- `mermaid-session.ts`: serializes complete Mermaid configuration/render transactions across renderer disposal and recreation, retaining only owner tokens.
- `renderer.ts`: Mermaid engine calls, `.internal-link` node wiring, per-render cancellation and cleanup.
- `label-angles.ts` / `label-angles.test.ts`: writes the `<` and `>` typed inside a double-quoted label as `#lt;` and `#gt;` in the copy of the source Mermaid draws, for the diagram types measured to read the codes.
- `renderer-labels.test.ts`: the source Mermaid is handed, the cache key, and that the escape's diagram types are Mermaid's ids.
- `renderer-math.test.ts`: the sanitizer keeps MathML for an allowed vault's render and no other.
- `label-source.ts`: shared scanning of quoted labels, comments, directives and metadata.
- `math-allow.ts` / `math-allow.test.ts` / `renderer-math-allow.test.ts`: error guard and Allow prompt for label math, with detection and redraw tests.
- `mount-queue.ts`: the render queue (start on mount, one at a time, ahead of the reader and nearest first) and the SVG cache.
- `diagrams.test.ts` / `mount-queue.test.ts`: language recognition, editing, and render-queue coverage.
- `clone-svg.ts` / `clone-svg.test.ts`: lightbox SVG clone keeps a unique id and rewrites Mermaid `#id`-scoped theme CSS.
- `diagram-dialog.ts`: inspect lightbox (zoom/pan); clones via `cloneDiagramSvg`. It announces itself open (after `showModal()`) and closed (from its one `close()`) through `src/webview/ui/inspect-view.ts`, so the Inspect layout plugin closes VS Code's side bars and panel while it is open. While open it is recorded in `inspected-diagram.ts`.
- `diagram-zoom.ts` / `diagram-zoom.test.ts`: the zoom buttons and Ctrl or Cmd with the wheel on a drawn diagram; sets the SVG's layout width from its own attributes (nothing is read at 100 %) and puts it back as Mermaid drew it.
- `inline-diagrams.ts` / `inline-diagrams.test.ts`: restores session widths and applies changed defaults; controls and the wheel listener wait for the first interaction with a drawing.
- Shared with Embeds, which zooms images the same way: `src/shared/zoom.ts` (range, steps, Fit), `zoom-store.ts` (the per-note zooms), `zoom-width.ts` (the widths and the scroll anchor), `wheel-zoom.ts` (how much a wheel event or trackpad pinch zooms: in proportion to its delta, a mouse notch is 15 %; the lightbox uses it too), and `src/webview/ui/zoom-controls.ts`, `zoom-binding.ts`, `zoom-wheel.ts` (the buttons, what they do, and the wheel listener).
- `selection.ts` / `selection.test.ts`: maps text selected in a rendered diagram to its source in the fence (the whole fence when it touches several nodes), for Copy link to this and agent captures. The mapping is remembered if the command palette or a CodeMirror update clears the typographic DOM selection. Commands that write into the note use the editor's real selection.
- `inspected-diagram.ts`: the open lightbox (its dialog, its clone and the drawing in the note it was cloned from).
- `drawing-fence.ts`: the fence of this note that a rendered diagram draws: by the position of its widget, or, inside a callout (one widget for the whole quote), the quote's fence written as the source the renderer left on the drawing; none for an embedded note's diagram or when two fences of the quote are alike.
- `inspected-selection.ts`: what Copy Link for Agents and Copy Link for Notes refer to while the lightbox is open: the selected label's source (the whole fence across several nodes, or with nothing selected), mapped by the same `selectedDiagramSource` as the note, and for a drawing that is no fence of this note an empty range at the caret, never the editor's own selection.
- `inspected-menu.ts`: gives the lightbox its right-click menu context (`inspectorMenuContext`) when a menu opens in it, for a drawing that is a fence of this note. Tested in `test/unit/diagrams/inspector-selection.test.ts`.
- `diagrams.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `livePreview` and `render`, and optionally `rpc`; provides no services. Listens to `render/fence`
and answers `editor/projectDiagramSelection` for a selection inside a rendered diagram, or for the open inspector;
emits `render/changed` when the editor palette changes. `vscodian.markdown.plugins.diagrams.enabled` defaults to true.
`vscodian.markdown.diagrams.zoom` (percent, 25 to 400, default 100) is the zoom a diagram starts at; it applies
immediately, to every diagram that has not been zoomed since the note opened. Images have no such setting: they start at 100 %.
No commands or default keybindings.

## Limits and differences from Obsidian

HTML labels are disabled until Allow and SVG is always sanitized. The
sanitizer keeps `<foreignObject>` (with its active content stripped) even
before Allow, because User Journey section titles and Event Modeling boxes
put their labels there whatever `htmlLabels` says. Mermaid's
base theme receives defaults from the editor's actual foreground and
background, including dark and high-contrast themes, in Mermaid's flat
`classic` look (its default `neo` look adds offset shadows). Nodes are filled a
step off the editor background and outlined clearly; lifelines are quieter than
the messages across them. Charts that need categories (pie slices, Sankey
nodes, color scales) cycle the editor's own chart colors (`--vscode-charts-*`),
eased toward the background so the editor's text stays readable on them.
Authored `classDef`, `style` and `linkStyle` colors are left to Mermaid; no SVG
inversion changes them. Only the look is Obsidian's reference: no Obsidian
code, CSS or palette is used, and VSCodian's frame and its Inspect, Copy and
Edit buttons differ from Obsidian's bordered frame and `</>` button.
The inspector clones the same sanitized SVG. A theme change refreshes inline
renders and closes an open inspector; reopen it for the refreshed palette.
While the inspector is open, VS Code's primary and secondary side bars and
panel are closed, so it has the window's room, and the ones that were open come
back when it closes, however it closes (see
[Inspect layout](../inspectLayout/README.md), which also says what a note in a
separate window gets).
Copy Link for Agents and Copy Link for Notes work in the inspector as on the
diagram in the note, from its right-click menu and the command palette: text
selected in it links the label's source in the fence (the whole fence across
several nodes), and with nothing selected they link the whole diagram. The
inspector is a modal dialog outside the editor, so it gets its own menu
context, a section that only those two items match: the note's Format, Insert
and Look Up items, which act on the note behind it, are not offered. A diagram
in a callout is found by the source the renderer left on it, among the quote's
fences. A diagram that is not a fence of this note (an embedded note's, or one
of two alike fences in a callout) refers to nothing: its menu offers neither
item and the commands copy nothing, instead of whatever the note behind the
inspector has selected. (A label selected in such a diagram in the note itself
still falls back to the editor's selection.)
Sankey node defaults are supplied through Mermaid’s per-node configuration using
its parsed, normalized CSV IDs; authored `nodeColors` and other frontmatter/init
styles keep their normal precedence. Temporary per-diagram defaults are restored
after rendering or failure.
Preparation observes Mermaid’s effective text-size budget. Raw-large documents
first use the normal capped renderer; only a successfully identified Sankey is
prepared and redrawn, preserving long comments/frontmatter without bypassing the
cleaned-input limit. The complete initialization/preparation/render/restore
transaction is serialized across plugin lifetimes, so a disposed renderer cannot
reset its replacement’s theme or trust configuration.
`--font-mermaid` follows the note text font (`--text-font`, Obsidian `--font-text`). A failed render uses Obsidian's
`mermaid-wrapper.is-guarded` chrome (title, error, Allow, source). Allow retries with `htmlLabels: true`, and the renderer sanitizes the resulting SVG. In trusted workspaces, new choices are stored by workspace folder or standalone document URI. An existing global Allow applies to all notes. Restricted Mode reads and writes the original global key (`vscodian.mermaid-vault-trust`).
`<` and `>` typed inside a double-quoted label keep their text, with HTML labels on or off: `"sigma(<h_t, k_t>/sqrt(d))"`,
`"k >= 1"` and `"residual -> Attention"` read as written. Mermaid itself drops `<h_t, k_t>` as an unknown tag, and until Allow
a lone `>` (`k >= 1` reads `k = 1`). Before drawing, the diagram's source (never the note) has each such bracket written as
Mermaid's entity codes `#lt;` and `#gt;`, except in an HTML tag (`<br/>`, `<b>`, `<a href='...'>`, `<img src='...'>`, `<div>`,
`<ul><li>`, `<table>`: the elements Mermaid draws as such once Allow is given, with single-quoted attributes). Comments, `%%{...}%%` directives, front matter, `accTitle:` and `accDescr:` text, and everything outside quotes (arrows,
shape brackets) are left as written. A string runs to its closing quote, over lines, as in Mermaid. It is not `&lt;`: its `;` ends
a statement in sequence, class, state and user journey diagrams, and pie, quadrant, xychart and others draw it as `&lt;`. Only
the diagram types measured to draw `#lt;` as `<` (Mermaid 12.4) are rewritten: flowchart, sequence, class, state, ER, mind map,
pie, quadrant, xychart, requirement, kanban, block, architecture, gitGraph, C4, treemap, packet, user journey, timeline, gantt,
treeView and Ishikawa. A sankey fails to parse the code, so it keeps Mermaid's own reading (a quoted `<m, n>` is dropped and a
`>` is drawn as `&gt;`), as do the types not measured. A label with no quotes (`A[k >= 1]`) goes to Mermaid as typed, so its `>`
is lost until Allow, as before. The render cache is keyed by the note's own source.
Mermaid types with KaTeX support, including flowcharts, sequence, class, state and mind maps, can typeset
label math such as `"$$a < b$$"` after Allow. Only an allowed render enables DOMPurify's MathML profile.
The sanitizer removes event handlers, unsafe URLs, `maction`, `annotation-xml`, and style elements and
attributes inside math.

Mermaid 12.4's flowchart database sanitizes label text before typesetting, so KaTeX can receive
`a &lt; b` and fail at the ampersand. In double-quoted labels on affected paths, VSCodian writes the
math operators as `\lt` and `\gt` in the render copy. Sequence and ER accept bare angles directly.
Before Allow, and for types that display the formula as text, math spans go to Mermaid as typed.
In unquoted labels on affected paths, write the TeX commands yourself or quote the label.
Inside a TeX text group such as `\text{...}`, use `\textless` and `\textgreater` for literal signs.
Until Allow, a diagram whose source has a `$$...$$` span outside comments, directives and accessibility or front-matter metadata is drawn as before, and a line under it, in the
error guard's own chrome, says "Math needs HTML labels. Allow them for this vault to draw it." with the guard's Allow button.
Allow trusts the vault and redraws the editor’s live diagrams, including queued renders. Diagram types without KaTeX support still display the formula as text. Before Allow, a class diagram with `<` or `>` in label math fails with Mermaid's KaTeX error, in the guard with its Allow button. A diagram without math, a diagram of an
allowed vault, and a diagram that fails to draw (the guard) are unchanged.
Inline Mermaid sizing follows Obsidian per-type `useMaxWidth` (false for flowchart/sequence/git/er; true for gantt/journey/class/state/pie). The fence is contained to the column (`contain: inline-size`) and scrolls horizontally when the native SVG is wider; height grows with the diagram. Do not shrink the SVG via CSS `max-width: 100%`, and do not let the SVG widen the note (the pane would clip it).

A diagram in the note can be zoomed in place, from 25 % to 400 %, without
opening the inspector: `−`, the zoom (click it to go back to the default), `+` and
**Fit** sit beside Inspect, Copy and Edit and show and hide with them, and Ctrl or
Cmd with the wheel (or a trackpad pinch) zooms where the pointer is. A plain wheel
still scrolls the note. `+` and `−` step through 25, 33, 50, 67, 75, 90, 100, 110,
125, 150, 175, 200, 250, 300 and 400 %; the wheel zooms continuously. Fit shrinks a
diagram wider than the column to the column's width, and sets 100 % when it
already fits. A zoom changes the diagram's layout width (its height follows), not a
transform, so the text below moves with it and a diagram wider than the column
scrolls sideways as a wide one does. Nothing is animated, and a diagram at
100 % zoom is drawn exactly as before: no styles are added and the layout is not
read.

The zoom lasts until the note closes and is kept in the webview's memory only: it is
never written to the file or to VS Code's state. It survives CodeMirror unmounting
and mounting the block again, and a theme change that draws the diagram again. It
belongs to the diagram's source text, so two diagrams with identical source zoom
together, and editing the source gives a different diagram that starts at the default
zoom again. Changing `vscodian.markdown.diagrams.zoom` moves only the diagrams that were not zoomed
(including one whose zoom button was clicked to reset it). The Vault Graph panel and
the inspector keep their own zoom.

Inside a callout or an embedded note, each drawn fence has its own Inspect
button. Its zoom controls appear beside that button on interaction; the
diagram obeys the same live default and source-keyed zoom as a standalone fence.
They show on hover or keyboard focus only: on a touch screen without a pointer
that hovers, neither they nor that Inspect button can be revealed, since a tap
there selects the outer block's source. Inspect inside a callout had the same
limit before zoom.

Wheel zoom cannot cancel the first wheel event of a gesture: the page listens
passively until a Ctrl or Cmd wheel is seen (a scrolling listener that can cancel
would hold up every scroll, which the quality budgets forbid), so that first event
zooms the diagram and the browser may zoom the page as well; the following events
are cancelled. A diagram type that fills the column up to a maximum width
(`width="100%"` with a `max-width`: Gantt, journey, class, state, pie) is zoomed
from that: at 100 % it is the width it has, and a zoom multiplies it, so in a
column narrower than its maximum width 100 % is the narrower width.

No Iconify icon packs are bundled, to keep the VSIX small: Mermaid's built-in
icons (architecture's `server`, `database`, …, treeView's folder and file
icons) draw, while a pack icon (`logos:react`, `mdi:…`) draws Mermaid's `?`
box and `fa:fa-car` stays text. Mindmap `::icon(...)` draws nothing, as in
Mermaid 12.3 itself.

ZenUML is left out on purpose: Obsidian and GitHub do not render it, its
2 MB renderer adds a page-wide stylesheet (with unscoped rules such as
`.container`) that stays until the editor reloads, and it ignores the editor
theme. A `sequenceDiagram` says the same.

The Obsidian behaviour above is 1.14.4's, which drew diagrams with Mermaid
11.13.0. Obsidian 1.15.0 no longer ships Mermaid: it renders Mermaid syntax
with its own Pele 1.8.0 (`lib/pele.min.js`), without the guarded-render
chrome, the vault trust prompt or the dark-theme invert filter, and colours
diagrams from new `--mermaid-*` theme variables (static read, 2026-11-21).
VSCodian still renders with Mermaid as described here; its output has not been
compared with 1.15.0's.

Live-reference visual parity remains for the owner's manual comparison.
