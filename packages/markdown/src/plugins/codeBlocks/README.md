# Code blocks

Shows syntax-highlighted code fences and indented code in Live Preview, with a
language label and Copy button, like Obsidian's code block editing.

## How it works

Code stays editable source lines in Live Preview, so the caret entering or
leaving a block never moves a line (Live Preview's `code-lines.ts` gives every
line its class and hides only the fence text; an unclosed fence hides
nothing). The fences show while the caret is in the block and the note has the
focus. This plugin highlights fences
whether or not the caret is in them, and puts the language label and Copy
button (`fence-flair.ts`) in the hidden opening fence line, positioned so the
line keeps the height of the text it replaces. Only fences of a language a code
processor accepts are replaced by a rendered widget; that registration is
renewed whenever the processors change. CodeMirror 6 Lezer parsers (`@lezer/*`
and `@codemirror/lang-sql`) and Prism fallback grammars load on demand on the
first labelled fence. Each requested language loads its Lezer parser (or Prism
components for languages without an official Lezer parser); aliases and
concurrent requests share a promise. Rendered Markdown code also loads
languages named by its nested fences. Editable
highlighting keeps what each block on screen was coloured from, maps existing
decorations during composition and colours only the part on screen. Up to
5,000 characters of code, every edit colours the block from scratch. A longer
block is parsed again only around what was typed; one in a language without a
parser (the Prism fallback) keeps its marks, which follow the text, and reads
each line an edit changed on its own. Half a second after typing stops, such a
block is coloured from scratch. An edit that
changes more than 100 characters, or grows or shrinks the block by more (a
fence opened or closed), colours it at once. Copy reads the code from the note
when it is pressed. Rendered code (embeds, callouts, processor output) gets
copy controls and labels from render passes, which own click handlers, original
text and late-result guards.

## Files

- `manifest.ts`: feature metadata and default enablement.
- `webview.ts`: editable-source, block and post-processor registrations.
- `post-process.ts`: rendered highlighting, copy controls and source reveal.
- `code-source.ts`: viewport highlighting, the pause after typing and the
  lazy-load lifecycle.
- `block-colors.ts`: what each block was coloured from, what an edit leaves of
  it, and its marks for the part on screen.
- `code-source.test.ts`: unit tests for rebuilding while reveal is frozen, and
  for keeping a fence's tokens through an edit above it.
- `long-code.test.ts`: unit tests for typing in long blocks.
- `fence-flair.ts`: label and Copy button in the hidden opening fence line.
- `processor-view.ts`: code processor rendering and its fence widgets.
- `code-highlight.ts`: Lezer AST + Prism fallback HTML highlighting and UTF-16 token ranges.
- `language-loader.ts`: lazy grammar promises, alias sharing and retry after failure.
- `language-loader.test.ts`: no-request, alias, concurrent-load and retry units.
- `code-selection.ts`: highlighted DOM click to Markdown source coordinates.
- `vendor.d.ts`: Prism bundle typing.
- `test/unit/codeBlocks/languages.test.ts`: Lezer and Prism fallback output and ESM chunk loading.
- `test/unit/codeBlocks/incremental.test.ts`: a part, and a block parsed again, coloured as a fresh parse.
- `code.test.ts`: source-offset, fence reveal and fence info unit tests.
- `codeBlocks.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `livePreview` and `render`; provides no service. Listens to
`render/postProcess`; emits no kernel events. `vscodian.markdown.plugins.codeBlocks.enabled`
defaults to true. No palette commands or default keybindings.

## Limits and differences from Obsidian

Unsupported languages remain plain code; supported languages highlight after
their components arrive. In a block over 5,000 characters:

- In a language without a parser, a changed line is read on its own until
  typing pauses, so inside a string or comment opened above it, it can be
  coloured as ordinary code. A line with a coloured string or comment running into
  or out of it, and a line over 5,000 characters, keep their marks. Reading a
  very long block of such a language at the pause holds the editor for a moment
  (thousands of lines of shell: about a second).
- While typing in a parsed language the colours can differ slightly from a
  fresh reading, mostly in code that does not parse. The pause makes them
  exact.
- Code that is not one document of its language (one JSON value on each line)
  cannot be parsed in part, so each key press parses all of it.

Selection/reveal
uses Markdown source offsets and VS Code owns undo and saving. Exact visual
parity remains for the owner's comparison.

Host-provided processors claim registered fence languages before generic code.
Only data (Markdown or HTML) crosses RPC; it passes through the normal sanitized
renderer. Generated tasks are read-only. Recursive output is bounded at eight
levels. Results cache by registry generation, language, source hash, URI and line
hint, with 64 completed entries. Disabling/replacing a provider cancels stale work.

- `api.ts`: host processor contract and caller ownership.
- `protocol.ts`: validated registry, request and result messages.
- `host.ts`: panel routing, trust, source containment and service lifetime.
- `processors.ts`: unique language ownership and late-result rejection.
- `processor-client.ts`: generation-aware cache and cancellation.
- `processor-view.ts`: fence interception and nested render-pass cleanup.

Host injects `editors`, the host services `settings` and `workspace`, plus optional `vaults`, provides `codeBlocks`.
Webview additionally injects `rpc`, listens to `render/fence`, and emits
`render/changed` when available processors change. External processors are off in
untrusted workspaces; this differs from executing Obsidian plugin code in the UI.
The source-line value is a render-context hint, not a validated edit location.
