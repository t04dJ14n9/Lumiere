# Agent instructions: VSCodian PDF

VSCodian PDF is one half of the "VSCodian — Obsidian-style Markdown Editor & PDF Reader" extension: a
PDF viewer built on EmbedPDF 3 that copies selections with exact page-and-box
locations. The repository's [AGENTS.md](../../AGENTS.md) applies; these rules
are specific to the PDF code. Read README.md for the layout and CAPABILITIES.md for the plugin table.

- `src/shared` must run anywhere: no DOM, VS Code or Node APIs. The package's
  `tsconfig.json` enforces this.
- The webview is untrusted. Every message from it goes through
  `parseViewerMessage`; add a validator when adding a message.
- Track editors per panel (`PdfPanels`), never by file path: the same PDF can
  be open twice.
- Keep the Copy link clipboard locator-first: `@path#page=N` (and `viewrect=`
  only when regions are enabled), a blank line, the blockquote, a newline —
  see `packages/agents/docs/agent-handoff-format.md`. Clipboard only: it
  never opens an agent chat; with no selection, copy the reading page's
  locator. UI entry is webview context menu (enabled whenever the PDF is
  active). The structured selection envelope is a separate contract
  (`docs/bridge-envelope.md`, command `vscodeEmbedPdf.bridge.envelope`).
- Copy Link for Notes (`vscodian.pdf.copyLinkForNotes`, `shared/note-link-text.ts`
  and `extension/plugins/pdf/note-link.ts`) is the viewer's, not the agent
  bridge's: a quote, a blank line and `[p. N](/path.pdf#page=N:~:text=…)` links
  a note can follow (the text directive names each page's part of the passage;
  the viewer works it out with the page text, `shared/note-link-passage.ts`),
  a newline. Clipboard only, no target setting; a PDF outside every workspace
  folder gets a warning, as no note could open its link.
- Features are plugins (`src/extension/plugins/<id>/`, listed in
  `catalog.ts`). Register every VS Code resource through the plugin's scope
  so it is released when the plugin stops; `test/unit/plugin-leaks.test.ts`
  fails otherwise. Names: plugin `agentBridge`, service `AgentHandoff`,
  command `copyLinkForAgent`.
- Prefer EmbedPDF's components and events over re-implementing them.
- The pages live in EmbedPDF's Stage: it lays out, scrolls and zooms them, and
  there is no scroll element to read `scrollTop` from. Move and read the view
  with Stage verbs (`goToPage`, `reveal`, `scrollTo`, `zoomTo`, reached with
  `useStageApi()`), never by DOM scrolling; page layers read their page with
  `usePage()`. VSCodian's shared types keep 1-based page numbers; convert to
  EmbedPDF's 0-based indexes and `PageRef`s only inside the webview.
- Keep annotations outside the PDF as a plain EmbedPDF annotation bundle
  (`embedpdf/annotations`, `shared/annotation-store.ts`), named by the PDF’s SHA-256.
- Dark paper is drawn by the engine, never by CSS invert: the viewer runs
  EmbedPDF's host with VSCodian's page reader (`src/engine-worker`, bundled by
  `scripts/engine-worker.mjs`; `docs/embedpdf-page-colors-patch.md`).
  `PAGE_COLORS_ENGINE_AVAILABLE` is its one switch. An EmbedPDF bump must pass
  `test/unit/dark-page-engine.test.ts`, which reads private members of
  EmbedPDF's `WorkerHost`.
- The viewer bundle stubs EmbedPDF's bundled fallback fonts, its
  `import.meta.url` wasm path, its worker source and its in-thread transport
  (`scripts/embedpdf-stubs.mjs`; VSCodian starts its own); a new EmbedPDF import
  that reaches those must still build under that plugin.

Run the checks from the repository root (`pnpm check`, then
`pnpm test:browser` and `pnpm test:vscode`).
