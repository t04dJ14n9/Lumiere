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

- `manifest.ts`: feature metadata and default enablement.
- `webview.ts`: language recognition, block and fence registrations, and link opening.
- `sankey.ts` / `sankey.test.ts`: normalized Sankey node defaults through Mermaid configuration, preserving authored precedence.
- `theme.ts` / `theme.test.ts`: editor-derived defaults (flat classic look, category colors), palette identity and theme-change observation.
- `mermaid-session.ts`: serializes complete Mermaid configuration/render transactions across renderer disposal and recreation, retaining only owner tokens.
- `renderer.ts`: Mermaid engine calls, `.internal-link` node wiring, per-render cancellation and cleanup.
- `label-angles.ts` / `label-angles.test.ts`: writes the `<` and `>` typed inside a double-quoted label as `#lt;` and `#gt;` in the copy of the source Mermaid draws, for the diagram types measured to read the codes.
- `renderer-labels.test.ts`: the source Mermaid is handed, the cache key, and that the escape's diagram types are Mermaid's ids.
- `renderer-math.test.ts`: the sanitizer keeps MathML for an allowed vault's render and no other.
- `math-allow.ts` / `math-allow.test.ts` / `renderer-math-allow.test.ts`: whether a source has `$$...$$` math, and the line with Allow under a diagram whose math waits for HTML labels.
- `mount-queue.ts`: the render queue (start on mount, one at a time, ahead of the reader and nearest first) and the SVG cache.
- `diagrams.test.ts` / `mount-queue.test.ts`: language recognition, editing, and render-queue coverage.
- `clone-svg.ts` / `clone-svg.test.ts`: lightbox SVG clone keeps a unique id and rewrites Mermaid `#id`-scoped theme CSS.
- `diagram-dialog.ts`: inspect lightbox (zoom/pan); clones via `cloneDiagramSvg`.
- `selection.ts` / `selection.test.ts`: maps text selected in a rendered diagram to its source in the fence (the whole fence when it touches several nodes), for Copy link to this and agent captures. The mapping is remembered if the command palette or a CodeMirror update clears the typographic DOM selection. Commands that write into the note use the editor's real selection.
- `wheel-zoom.ts`: how much a wheel event or trackpad pinch zooms the lightbox (in proportion to its delta; a mouse notch is 15 %).
- `diagrams.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `livePreview` and `render`, and optionally `rpc`; provides no services. Listens to `render/fence`
and answers `editor/projectDiagramSelection` for a selection inside a rendered diagram;
emits `render/changed` when the editor palette changes. `lumiere.markdown.plugins.diagrams.enabled` defaults to true.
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
code, CSS or palette is used, and Lumiere's frame and its Inspect, Copy and
Edit buttons differ from Obsidian's bordered frame and `</>` button.
The inspector clones the same sanitized SVG. A theme change refreshes inline
renders and closes an open inspector; reopen it for the refreshed palette.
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
`mermaid-wrapper.is-guarded` chrome (title, error, Allow, source). Allow persists vault trust (`lumiere.mermaid-vault-trust`, Obsidian `mermaid-vault-trust`) and retries with `htmlLabels: true`; SVG output is still sanitized. Untrusted renders keep `htmlLabels: false`.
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
Math in a label, `"$$\alpha_t = \sigma(\langle h_t, k_t \rangle / \sqrt{d})$$"`, is KaTeX and needs HTML labels: it draws once Allow
is given (flowchart, sequence, class, state, mind map and the like) and reads as typed before it. Mermaid draws it as MathML, so a
render of an allowed vault, and only that, keeps MathML (`allowMathMl` of `graphicsSanitizerOptions`, DOMPurify's MathML profile:
no `maction`, `annotation-xml` or other element that holds script or HTML; the usual event-attribute and URL checks apply, and a
`<style>` inside math is removed). Any other render drops MathML as before. Mermaid hands a span to KaTeX with its `<` as `&lt;`, a
parse error that failed the whole diagram right after Allow, so with HTML labels on a `<` or `>` in a `$$...$$` span of a quoted
string is written as KaTeX's `\lt` and `\gt` (set as `<` and `>`) in the copy Mermaid draws, and the text around the span follows
the rule above. Without HTML labels the span is drawn as typed, so its brackets are entity codes like the rest. Limits: a label
with no quotes (`A[$$a < b$$]`) is not rewritten and still fails after Allow, so quote it; and a class diagram, which hands its
math to KaTeX even before Allow, fails on a `<` in a span until Allow.
Until Allow, a diagram whose source has a `$$...$$` span (not in a `%%` comment) is drawn as before, and a line under it, in the
error guard's own chrome, says "Math needs HTML labels. Allow them for this vault to draw it." with the guard's Allow button.
Allow trusts the vault and draws the diagram again, as the guard does, and the line goes. A diagram without math, a diagram of an
allowed vault, and a diagram that fails to draw (the guard) are unchanged.
Inline Mermaid sizing follows Obsidian per-type `useMaxWidth` (false for flowchart/sequence/git/er; true for gantt/journey/class/state/pie). The fence is contained to the column (`contain: inline-size`) and scrolls horizontally when the native SVG is wider; height grows with the diagram. Do not shrink the SVG via CSS `max-width: 100%`, and do not let the SVG widen the note (the pane would clip it).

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
Lumiere still renders with Mermaid as described here; its output has not been
compared with 1.15.0's.

Live-reference visual parity remains for the owner's manual comparison.
