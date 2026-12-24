# Live Preview

Renders Markdown in place and reveals syntax around the caret, like Obsidian's
Live Preview. Each panel can switch between Live Preview and Source mode.
**Toggle Live Preview/Source Mode** opens the note in VS Code's text editor
instead, as **Toggle Text Editor** does.

## How it works

A shared document tree feeds block indexes and viewport inline decorations.
It is CodeMirror's own syntax tree: the editor parses a note once, in
CodeMirror's language, and Live Preview reads that tree and only asks the
parse to go further when it needs more of the note (as in Obsidian, one tree
for everything). For a large note it starts as the opening band; when the
viewport passes its end, the parse is pushed up to the viewport and a margin
before the frame paints, and idle slices of a few milliseconds finish the
rest, during scrolling too (CodeMirror's own background parse stops 100,000
characters past the viewport).
Feature renderers are selected in catalog rank order; generic core blocks use
the base slot. Caller-bound registrations retain the contributing plugin's owner.
Built-in block renderers declare their eligible node names. Structural syntax
is discovered once per tree and reused across registrations; unrelated inline
syntax and match predicates are skipped. Undeclared or inline node renderers
retain complete discovery.
The engine compartment switches presentation without replacing the document.
Inline decorations map through IME and selection-only mouse drag updates.
Viewport changes during a drag or scrollbar press render newly visible text using
the frozen reveal selection; rendered clicks map visible text back to source
before syntax is revealed.
A coloured highlight (`==🔵text==`, Obsidian 1.14; the square `==🟦text==`
too, as in 1.15) shows in its colour with
the emoji hidden, or a swatch in its place while the caret is in it, as
Obsidian shows it. A click on the swatch is Formatting's colour menu.
Emphasis around a highlight remains parsed inside a word, including its colour
emoji, so moving the caret outside hides both pairs of syntax markers. The
syntax parser and HTML renderer share the highlight-aware emphasis flanking rule.

## Files

- `manifest.ts`: core metadata and Toggle Source command.
- `api.ts`: renderer, inline context and service contracts; `documentTree`,
  CodeMirror's syntax tree as Live Preview needs it (a prefix while a large
  note is still parsing, never covering less after an edit than before it);
  `treeReached`, where a transaction's tree became more than the old one
  parsed again, for indexes of the note.
- `host.ts`: native Toggle Source command routing.
- `mode-status.ts` / `mode-status.test.ts`: the active note's mode on the status bar (`$(eye) Live Preview` or `$(code) Source`; a click switches it).
- `protocol.ts`: the panel's `mode` notification, sent when it starts and when it changes.
- `webview.ts`: engine/service, invalidation, fallback and mode registrations.
- `registry.ts`: renderer facets and reveal rules.
- `find-match.ts`: whether a match the find bar highlights
  (`shared/note-find.ts`) touches a range, which reveals source where a
  selection would not; `find-match.test.ts` covers it.
- `hidden-marks.ts`: where a click or drag over hidden marks lands;
  `test/unit/livePreview/hidden-marks.test.ts` covers it.
- `block-lines.ts`: line classes of quotes, with a bar for each level, code blocks and tables shown as source.
- `document-tree.ts`: pushes CodeMirror's parse past the viewport when the
  viewport outruns the tree, and finishes a large note in idle slices.
- `../../markdown/dialect/language.ts`: the parser CodeMirror's language
  runs, with the first-line frontmatter rule Lezer's block reuse lacks.
- `document-tree.test.ts`: first-paint band, one parse shared with
  CodeMirror, viewport catch-up, idle slices, reach kept across edits,
  progress handed on, first-line frontmatter edits, indexing what a parse
  newly reached.
- `frontmatter-placeholder.ts`: the Properties skeleton shown for a complete YAML
  fence until Properties registers; it remembers its measured height for the
  sheet (`markdown/properties/sheet-height-memory.ts`).
- `pending-blocks.ts`: empty shells for the blocks that features still to load
  will draw (`shared/first-view.ts` lists which); `pending-blocks.test.ts`
  checks that the shells match the blocks the renderers match.
- `blocks.ts`: block index, widget decorations and render revision. A block
  that starts after `> ` (display math or a diagram in a quote) carries its
  Markdown without the later lines' quote markers, which is what its widget
  renders (`../../markdown/quoted-block.ts`).
- `block-estimate.ts`: updates one offscreen block's stored height without
  rebuilding the other block decorations.
- `quoted-block.test.ts`: quote markers stay out of a quoted block's render.
- `revealed-block.ts`: whether a block shows its source, and the editing
  preview after a revealed block's source.
- `block-discovery.ts`: structural syntax cache and renderer candidate selection.
- `block-discovery.test.ts`: registration cost, discovery parity and unrestricted renderers.
- `inline.ts`: basic inline decoration builder.
- `task-heading.ts`: draws a task whose text opens with `#` as a heading.
- `inline-plugin.ts`: when inline decorations are built again, and their
  composition/drag lifetime.
- `offscreen-reuse.ts`: while only the caret moves, persistent widgets off
  screen (tall embeds) keep what they drew, apart from those in the
  paragraphs the old or new selection reveals; `offscreen-reuse.test.ts`
  checks this against a full drawing over random selections.
- `highlight-colour.ts`: a coloured highlight's class and emoji.
- `../../markdown/dialect/highlight-emphasis.ts`: highlight-aware emphasis flanking,
  shared with the HTML renderer.
- `html-elements.ts`: pairs the parser's HTML tags into elements and says how
  each is drawn.
- `../../markdown/dialect/html-pairs.ts`: the parser rule that reads the inside
  of an element apart, so no delimiter pairs across its tags.
- `inline-html.ts`: draws an element of one line.
- `html-multiline.ts`: draws an object over several lines, from a state field
  (a view plugin may not replace a line break).
- `html-widget.ts`: the object's widget.
- `html-click.ts`: which clicks on an object select its source, and when;
  `html-click.test.ts` covers it.
- `html-object.test.ts`, `inline-html.test.ts`: which elements are drawn, how,
  and when their source shows.
- `code-lines.ts`: code block lines; only fence text hides, so reveals never
  change the layout. Thematic breaks are likewise one decorated line.
- `rendered-position.ts`: visible-text projection and DOM-to-source mapping.
- `motion.ts`: Escape and vertical motion around rendered blocks and block
  elements written in a line, visible-widget queries and disjoint fold spans.
- `core.test.ts`: reveal, motion, mode and lifecycle unit coverage.
- `inline.test.ts`: basic/custom decoration and line-deduplication units.
- `../../../test/unit/livePreview/nested-formatting.test.ts`: formatting commands
  followed by caret-outside syntax hiding.
- `inline-viewport.test.ts`: scrollbar and drag viewport rendering, frozen reveal,
  selection-only stability and composition mapping units.
- `code-lines.test.ts`: code and thematic break line classes and hidden text.
- `invalidation.test.ts`: incremental index and decorations equal a full rebuild (randomised); invalidation reasons.
- `../../../test/unit/livePreview/decoration-only-effects.test.ts`: block visits per
  transaction (`showSource` calls, which widget counts miss): a decoration-only
  effect visits none, an unregistered one, Find's query or a parse that advanced
  visits all (or draws the new blocks), and a registered effect beside a caret
  move or an edit leaves the rest alone.
- `decoration-cost.test.ts`: renderer matches and widgets built per caret move and edit on a 4,000-block note.
- `viewport-cost.test.ts`: tree steps to decorate one screen, the same in a note four times longer (counted, not timed).
- `heading-drag.ts`: a drag that starts at the start of a heading's text,
  its `#` marks hidden (reveal is frozen from the press), starts at the start
  of the line, so the selection takes the marks as in Obsidian.
  `heading-drag.test.ts` covers it.
- `plain-edit.ts`: whether an edit is plain text that can change no block
  (no line break or block mark, the line's leading marks kept, the same
  blocks around it in the tree after it); indexes of the note's blocks then
  map their positions instead of walking the whole note on every keystroke.
  `test/unit/livePreview/plain-edit.test.ts` applies random edits and checks
  every index that took that shortcut against a fresh walk.

## Incremental invalidation

Each transaction yields `RenderInvalidation`s (`invalidation.ts`):
`{ fromLine, toLine, reason }` with reason `text` (the lines whose blocks a
text change may have altered: every top-level syntax node, before or after
the change, that touches it or the region found so far, widened to whole
lines until stable), `selection` (lines the caret left or
entered, and the selection's lines when the caret starts or stops revealing) or `metadata` (an effect, a reconfiguration or a renderer change:
every line). An effect counts as `metadata` unless it is the editor's focus or
the caret's placement, or its plugin registered it as decoration-only (`decorationOnlyEffect`, in
`src/webview/ui/decoration-only-effects.ts`, called from the state field that
consumes it): `setHunks`, `setPeek`, `setBlame`, `setBlameIdentity`,
`setFlashing` and `setMarkers`, which feed only their own decorations, so the
git gutter's refresh after each typing pause redraws no block. An effect not
registered, or any effect beside one, still redraws everything: the renderer
contract below lets an effect ask for a redraw. So does a parse that reached
further since the last transaction, with no edit (`parseAdvancedWithoutEdit`):
the tree is read from the state, so a decoration-only effect can be the first
transaction to see it, and `blockIndex` then finds every block again. Find's query effects and the
pointer's press and release are not registered; they change what a block
reveals. The `text` region is computed in `changed-region.ts`, which
needs no DOM; `api.ts` offers it to other plugins' indexes as
`changedBlocks` (sticky scroll's headings, the line-number gutter).

- `blockIndex` indexes only the `text` region again. Blocks before it are
  kept as the same objects; blocks after it are shifted copies. A region over
  half the note, or a block found there that reaches outside it, falls back
  to a full index.
- Opening: until the features have loaded, a frontmatter fence is the Properties
  skeleton (`frontmatter-placeholder.ts`: the sheet's rows, muted, in its own
  classes, so the sheet replaces it without anything moving), and a callout,
  table, display math, Mermaid fence or embed whose feature is on but has not
  registered is an empty `DeferredBlockWidget` of its estimated height
  (`pending-blocks.ts`) instead of raw Markdown. A shell is dropped when its
  renderer registers, and all of them when `editor/featuresLoaded` says every
  feature has loaded, so a feature that failed shows its source.
- `blockDecorations` rebuilds decorations only for blocks that are new to
  the index or touched by an invalidation, found by binary search;
  `metadata` (or more than half the blocks dirty) rebuilds all. A caret move
  costs O(log blocks + blocks it enters or leaves).
- Costs that remain document-wide (measured with
  `scripts/measure-decorations.ts`; `decoration-cost.test.ts` pins the
  counts): an edit still rebuilds the widgets of every block after it
  (widgets carry source positions; their DOM is kept because the source did
  not change), and `blockIndex` maps the positions of every block after it.
  On a 16,000-block note (372 KB, a loaded machine) an edit at the start
  costs about 10 ms more than the syntax tree's own ~11 ms; at the end, about
  1 ms more; a caret move about 0.05 ms (was 2.8 ms).
- Renderers' `match` and `range` may read only the node and the text around
  it; anything else they depend on must reach them as a facet change or an
  effect (not one registered as decoration-only). `invalidation.test.ts` checks, over thousands of random edits and
  caret moves, that the incremental index and decorations equal a full
  rebuild. A renderer's optional `nodes` list must name every syntax node
  its `match` can accept; omitting it retains the complete traversal.

## Services, events and settings

Webview injects `editor`, `commands` and `render`, and optionally `rpc` (to
report its mode); host injects the host service `hostCommands` and `editors`,
and optionally `views` (the mode entry). Provides `livePreview`, which also
says whether the note's Properties were stored collapsed when the panel opened
(`propertiesCollapsed`, from the `ready` answer), so the sheet starts that
way. Listens to `render/changed` and `editor/modeRestored`; emits no kernel
events. Initial mode comes from `editor.defaultMode`; Toggle Source changes
only the active panel.
Renderer registrations belong to their caller and dispose with that caller.

## Limits and differences from Obsidian

Source mode retains the inline title (when it is on). A block covering the whole document has no
outside destination for Escape. Rendered-position mapping refuses mismatched DOM
text such as embedded media/math. VS Code owns text/undo; exact visual parity is
left to the owner's manual comparison.

The `visiblePosition` service query places external badges after replacement
blocks without exposing renderer internals to marker providers.

### HTML written in a line

As read in Obsidian 1.16.2, a complete HTML element inside a line is drawn, not
shown as tags. What an element is comes from the Markdown parser: an opening
tag and the closing tag of its name, both in one paragraph, heading, list item,
quote line or table cell, or a void element (`<br>`) or a self-closed tag
alone. An opening tag that is never closed stays as typed (`List<String>`), and
nothing is drawn in code, math, a wikilink or an image's alternative text.
No emphasis, code, math or other delimiter inside an element pairs with one
outside it (`Ann<sup>*</sup>, Bob<sup>*</sup>` shows two asterisks); two on the
same side still format. A tag alone in backticks (`` `</i>` ``) is a mention and
closes nothing; any other closing tag written after the opening one does close
it, inside a longer code span too. Past 32 levels of nesting delimiters pair as in CommonMark.

The text tags `kbd u ins s del mark sub sup b strong i em small span font` are
drawn in place while their attributes only style text (`color`,
`background-color`, `font-weight`, `font-style`, `text-decoration` in `style`,
`<font color>`): the tags hide, the text stays editable and its Markdown is
formatted. Every other element, and one of those with another attribute
(`title`, `class`, `id`), is one object: the Render plugin sanitizes its source
as an HTML block's (no Markdown inside it is read) and Embeds resolves its
images and media. A block-level element takes a row of its own, with an Edit
button on hover; Up and Down enter one that covers its lines at the caret's
column, as they do an HTML block. `script style link meta object embed webview` are never drawn,
and an element the sanitizer empties shows as its source. An element at either
end of a link's text is part of the link. `<mark>` is plain yellow, in place or
drawn, not the colour of `==highlight==`.

An object reveals like any inline element; alone on its line it takes the whole
line. A single click selects its source once no second click has followed
(220 ms), so a drag or a double click selects the drawn text instead, and Copy
takes that text. A link in it follows on Mod-click, a middle click or Enter. A
focused link, field, `<summary>` or player with `controls` keeps its keys and
its clipboard (`webview/ui/drawn-control.ts`): none of them change
the note.

Known differences from Obsidian: a plain click on a link shows the source;
emphasis around an object styles it; table cells, callouts and embeds are
rendered Markdown, which formats Markdown inside tags, pairs delimiters across
them and colours `<mark>` as a highlight; the sanitizer, link and
remote-content policy are VSCodian's (render plugin). A drag that starts on the
outer half of an object's first or last character, where the browser would put
the caret in the note's text, selects nothing.

### Reveal rules

Follows the measured [Obsidian rules](../../../docs/OBSIDIAN_REVEAL_RULES.md).
Nothing is revealed unless the note has the keyboard focus and its caret has
been placed (`webview/ui/editor-focus.ts`); `revealRanges`, which every reveal
test reads, is empty otherwise but for the matches the find bar highlights. A block renderer
whose `showSource` depends on the caret reads those ranges too.
While focused, any selection touching an inline element (inclusive endpoints) reveals its
outermost ancestor and the transitive chain of directly abutting elements;
one character or space breaks the chain. Escapes and heading/quote marks reveal
on selected lines. Tasks reveal only through the checkbox end (columns 0–5
for `- [ ]`). Both code fences reveal anywhere in the block. Callouts reveal
source with quote marks per line and inline syntax per element. Definition
markers reveal when the selection touches `[` to `:`; math and HTML blocks
reveal whole (`script`, `style` and their like always stay source); an
unclosed code fence hides nothing. Display math keeps its formula
typeset just after the source (`editingPreview`: a block below it, or the
math plugin's own inline preview when the `$$` share a line with text). Images
keep theirs the same way (owner request 2026-11-21, Obsidian 1.12's
behaviour; a renderer with `revealsOnlyAtCaret`, so a match of the find
bar leaves them drawn): an image alone on its line is a block
with `editingPreview`, and an image in text is drawn again after its source
through `widgetAfter` (embeds' `image-reveal.ts`); images join reveal chains.
Note, PDF and media embeds are placed the same way, as in Obsidian.
Up and Down enter a revealable block at its own start when a list, quote or
indentation prefix comes before it on its line (`motion.ts`). A click on a
rendered math block reveals it as in Obsidian, selecting the formula. Callout
title/body clicks and Edit select the whole source; their fold buttons toggle disclosure.
A click on a drawn horizontal rule selects its source (head at start) via the
same `selectRenderedSource` handoff so typing replaces the rule.
Rendered fenced code (diagrams,
queries, processed code) only from its Edit button, selecting the code
(`BlockEditing` in `src/webview/ui/markdown-widget.ts`).
Tables and Properties retain their widgets; bullets, numbers, tags and comment
markers stay visible. Footnote references deliberately retain superscript
rendering except when a caret touches the reference itself.
The matches the find bar highlights (the current one, and all after Find all)
reveal the source around them, as Obsidian's search highlight does, with or
without focus. They are not the selection: while the bar is open `revealed`
and `revealRanges` count them beside it, so the rules above apply. Footnote
references, which keep rendering under a selection, and tables, which the
caret never turns into source, ask `findMatchTouches` (provided through
`api.ts`); images stay drawn under a match (`revealedAtCaret`). Properties keep
their widget for a match too.
A click at the edge of hidden marks puts the caret outside them; a drag or a
Shift-click takes a span's marks with its whole visible text, and otherwise
leaves an end among them at the text's edge or outside the span
(`hidden-marks.ts`). Before a line motion, a caret not yet placed inside a
drawn block has that block's source shown (`revealCaretBlock`, which Vim calls
too), so the motion goes on from its own line.

`reveal-rules.test.ts` documents the inline and line rules as caret-offset tables;
`test/unit/livePreview/reveal-plugins.test.ts` checks feature renderer composition.
