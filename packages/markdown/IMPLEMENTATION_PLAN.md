# Markdown Workshop — implementation plan

Companion to [DESIGN.md](DESIGN.md). It lists the phases in order, what each
must deliver, how to check it, and where every source file goes. Section
numbers such as §12 refer to DESIGN.md.

## Testing policy (clarified 10 October 2026)

The owner will accept the extension by testing it hands-on with computer use.
New automated coverage is **unit tests by default**; existing browser and
native suites remain required checks:

- Port a source unit test when it still covers behaviour that exists here.
  Write unit tests for new logic (kernel, vault resolution, plugin wiring,
  routing, API) using `test/support/vscode-fake.ts` and in-memory fakes.
- Do **not** port the source browser suites, native suites or fuzzers. Mark
  their ledger rows `retired` with the reason "covered by computer-use
  acceptance (docs/MANUAL_TEST_PLAN.md)".
- Keep the existing suites (`pnpm test:browser`, `pnpm test:vscode`),
  including later owner-approved targeted regressions. Fix them when a
  change breaks them; add browser/native coverage only with explicit owner
  approval. Historical test counts below describe those runs, not the
  current suite size.
- For broader acceptance, maintain `docs/MANUAL_TEST_PLAN.md`:
  scenarios the owner runs with computer use, grouped by plugin. Each has
  setup (a note in `test/fixtures/vault`), steps and the expected result.
  Draw them from the retired source scenarios and DESIGN §13–§17; one
  scenario may cover several retired tests. Add each plugin's scenarios in
  the phase that delivers the plugin.

This replaces every earlier requirement below to port browser or native
suites, fuzzers or flaky-test investigations. Phase 3's first record is
re-judged under this policy.

The merge gate is AGENTS.md's. Before every push run `pnpm check`,
`pnpm test:browser` and `pnpm test:quality`; before merging, and before
pushing a change to editor integration, also `pnpm test:vscode`.
`pnpm check:full` runs all four in that order and stops on the first failure.
`check` already includes unit tests. CI's `check`, `browser`, `quality` and
`vscode` jobs run the same suites, the real-VS Code specs in a pinned VS Code
release on a private display, and gate every merge. Packaging, the secret scan
and the advisory audit are separate CI jobs, not part of `check:full`.

On a busy shared host, `MARKDOWN_WORKBENCH_TEST_CONCURRENCY=1` limits unit-test
workers without changing assertions or performance deadlines. To run the existing
native scenarios without installing a VSIX, set
`MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1`; the harness loads the built checkout with
`--extensionDevelopmentPath` and keeps its disposable profile, home and extensions
directory. The default native run still tests the packaged extension.

On macOS, an empty test home can prompt for Keychain access. For credential-free
synthetic runs, `VSCODE_TEST_MOCK_KEYCHAIN=1` opts into Chromium's mock Keychain.
It is off by default; never use it with real accounts or personal profiles.
The native harness requests custom rendered menus for its DOM driver. Some forks
(including Cursor 3.23 on macOS) still use native menus; verify those paths with
native computer-use rather than replacing menu assertions with palette commands.

## How to work

- Source: `~/Code/human-learning`, branch `claude/markdown-integration`,
  commit `ff3a902ef4ec50a136455c0cf2ccaff698682a06`. Read it with
  `git -C ~/Code/human-learning show ff3a902e:<path>`, or extract it once:

  ```sh
  mkdir -p /tmp/mw-source && git -C ~/Code/human-learning archive ff3a902e \
    packages/markdown-editor packages/vscode-extension/src packages/vscode-extension/test/vscode-e2e \
    docs/markdown-integration.md docs/markdown-integration-handover.md | tar -x -C /tmp/mw-source
  ```

  Never edit any human-learning checkout or worktree.

- Template: `~/Code/vscode-embedPDF`. Copy its toolchain files and adapt them;
  do not change that repository.
- Port behaviour with its unit tests (see Testing policy). Every source test
  has a ledger row in `docs/TEST_LEDGER.md`: ported, rewritten, changed or
  retired with a reason. None is dropped silently.
- Follow "Code norms" in AGENTS.md. New and ported code meets them from the
  start; `pnpm check` enforces the mechanical part.
- Keep each phase's tree green. Run checks in this order, never two at once
  (the smoke suites load built files):

  ```sh
  pnpm check            # format check, lint, typecheck, unit tests, contributions check
  pnpm test:browser     # existing Chromium suite
  pnpm test:vscode      # existing native suite in an isolated VS Code profile
  ```

  `pnpm check:full` runs those three in order. On headless Linux, use
  `xvfb-run -a pnpm check:full` with its private display. Coordinate suites
  across shared worktrees; never reuse or terminate an unrelated test server.

- At the end of each phase, add a dated record (template at the end) and
  commit with a message naming the phase. Do not push, publish or install into
  the owner's own editor profiles without approval.
- Obsidian is a behaviour reference. Do not copy code, CSS or icons from the
  Obsidian bundle in `~/Code/obsidian-re`. Use a disposable vault for
  comparisons.

## Target tree

```text
vscode-markdown-workbench/
├── AGENTS.md  CLAUDE.md  README.md  DESIGN.md  IMPLEMENTATION_PLAN.md
├── API.md  CAPABILITIES.md  CHANGELOG.md  THIRD_PARTY_NOTICES.md  LICENSE
├── docs/          MANUAL_TEST_PLAN.md  PARITY.md  TEST_LEDGER.md  images/
├── package.json   pnpm-workspace.yaml  tsconfig*.json  eslint.config.mjs  .vscodeignore
├── scripts/       build.mjs  prism.mjs  generate-contributions.ts  third-party-notices.mjs
│                  measure-editor.ts  test-ledger.mjs
├── src/
│   ├── kernel/    context.ts  fiber.ts  events.ts  services.ts  schema.ts
│   │              protocol.ts  errors.ts  logger.ts  index.ts  README.md
│   ├── shared/    rpc/{envelope,endpoint}.ts  document/{authority,coordinates,wire}.ts
│   │              positions.ts  fuzzy.ts  agent-reference.ts  errors.ts  media-kinds.ts
│   ├── markdown/  dialect/  metadata/  html/  properties/  tables/  search/
│   │              tags/{grammar,tree}.ts  tasks.ts
│   ├── host/      extension.ts  bootstrap.ts  presets.ts  workbench.ts  settings.ts
│   │              transport.ts  api/{types,facade,external}.ts
│   ├── webview/   main.ts  bootstrap.ts  transport.ts  vscode-api.ts
│   │              ui/{menu,edge-scroll,icons,notice}.ts  styles/base.css
│   ├── workers/   vault.ts  search.ts
│   └── plugins/   host.ts  webview.ts  <id>/{manifest,protocol,api,host,webview}.ts …
└── test/
    ├── support/   vscode-fake.ts  memory-fs.ts
    ├── unit/      kernel/  shared/  markdown/  contributions.test.ts
    ├── browser/   smoke suite only (existing 14 tests)
    ├── vscode/    native smoke only (existing 1 test)
    └── fixtures/  vault/ (.obsidian marker; notes used by MANUAL_TEST_PLAN.md)  media/
```

Plugin unit tests sit beside their code (`src/plugins/<id>/*.test.ts`); the
unit command runs `src/**/*.test.ts` and `test/unit/**/*.test.ts`.

## Phase 0 — Repository

Deliver:

- `package.json` with the identity in DESIGN §0, `engines.vscode` `^1.90.0`,
  scripts `build`, `watch`, `typecheck`, `lint`, `test`, `test:browser`,
  `test:vscode`, `check`, `contributions`, `package`, `ledger`.
- tsconfig projects per DESIGN §22. A deliberate import of `vscode` or
  `document` from `src/kernel` must fail typecheck. Keep that as a negative
  check in `test/unit/layers.test.ts`, which runs `tsc` on a fixture.
- ESLint config from PDF Workbench, plus the import boundaries of DESIGN §3
  and §6.1.
- `scripts/build.mjs` producing the outputs of DESIGN §22. In this phase each
  entry may be a stub.
- `AGENTS.md`, `CLAUDE.md` (one line pointing to AGENTS.md), a README stub,
  `LICENSE` (MIT).
- `docs/TEST_LEDGER.md` generated by `scripts/test-ledger.mjs` from the
  source commit. List every unit test title (`tsx --test --test-reporter=spec`)
  and every browser and native scenario (`playwright test --list`), each with
  status `todo`.

Accept: `pnpm install && pnpm check && pnpm build` pass. The ledger lists the
source branch's 106 unit tests, 293 browser scenarios and the Markdown native
scenarios.

## Phase 1 — Kernel, schema and RPC

Deliver `src/kernel` (DESIGN §5) and `src/shared/rpc` (§8.4):

- `Context`, `Fiber`, `Service`, lifecycle states and transitions, service
  gating and replacement, `effect`, child fibers, typed property access with
  `UndeclaredService`.
- Events with the five dispatch modes and per-listener error isolation.
- `Schema` with `parse`, inferred types and `toJSONSchema()`.
- `defineProtocol`, plugin channels, request/response/notify/cancel,
  timeouts, validation of params and results both ways.
- `src/kernel/README.md`: the model, and every difference from Cordis.

Accept: conformance tests cover each bullet, including disposal order (LIFO),
re-gating when a provider stops and returns, `update` with and without
`reconfigure`, failure inside async `apply`, and a dropped invalid message.
Kernel under 800 lines without tests.

## Phase 2 — Pure layers

Port the pure modules with their unit tests (file map below): `shared/`
(authority, coordinates, positions, fuzzy, agent reference, media kinds) and
`markdown/` (dialect with a single parser, metadata, HTML renderer factory,
properties, tables model and operations, search query and evaluation, tags,
tasks, footnotes, fragments).

- Replace the four parser configurations with `markdown/dialect`.
- Build `markdown/metadata` (DESIGN §10.2). Re-express `noteHeadings`,
  `noteFragment`, `noteTags` and `footnotes` over it, keeping their tests
  green.
- Split `render.ts` into `markdown/html/*` and `createRenderer()`; move
  `renderProperties` out (it goes to the `properties` plugin in phase 4).
- Replace `shared/match.ts` with `shared/fuzzy.ts` (Obsidian scoring, study
  §8) and update its tests to the new ranking; record the change in the
  ledger.
- Port `formatMarkdownAgentReference` and its tests from
  `vscode-extension/src/agentClipboard.ts` (Markdown part only).

Accept: every ported unit test passes; the ledger shows them `ported`.

## Phase 3 — Core plugins and a working editor

Deliver the core plugins of DESIGN §13 except `vault` (stub its service with
the source's resolution behaviour behind the `VaultIndex` interface) and
`markers`:

- `document` (§8): session, authority, undo groups, save, flush through
  `document/willSave`; webview synchronizer and input groups.
- `editor` (§9): provider, panels, panel, view transfer, webview HTML;
  webview `EditorView`, compartments, precedence slots, `menu`, theme, focus,
  reveal, view state and presentation.
- `dialect`, `render` (§10.4), `livePreview` (§11) with the renderer registry
  and the basic-syntax renderers, and Source mode.
- `commands` (§14) with `save`, `undo`, `redo`, `close`, `saveClose`,
  `openAsText`.
- `resources` (§12.4).
- Host and webview bootstraps and presets: `minimal` and `obsidian` (which,
  at this phase, equals the core plugins).
- Browser harness: `test/browser/fake-host.ts` speaking the new RPC (done;
  smoke suite only).

Still to finish (from the first Phase 3 record): source block rendering
through the new registry and `render` service, clipboard routing,
structural block motion (ArrowUp/Down over blocks, Escape out of block
source), and the remaining view-transfer behaviour.

Accept: the items above work; unit tests cover the core logic you can test
without a browser (document session and authority, undo groups, flush and
save ordering, view-state capture and restore, reveal rule, renderer registry
add and remove, Source mode switching); a kernel-level test shows
`livePreview` off gives plain source with no widget; the smoke suites pass;
`docs/MANUAL_TEST_PLAN.md` exists with core scenarios (typing, save, undo and
redo, two panels of one note, external edit, CRLF, Source mode, reveal around
the caret, Escape and arrow motion over blocks, window reload recovery).

## Phase 4 — Feature plugins

Port each feature into its plugin (DESIGN §13), with its tests, in this order
so that dependencies exist first:

1. `folding`, `lineNumbers`, `indentGuides`, `spellcheck`, `autoPair`,
   `smartLists`, `vim` (setting-backed; remove the `workspaceState` toggle)
2. `formatting` (restore the editor commands; DESIGN §14)
3. `links` (rendering and clicks; host opening via `links/open`, §16)
4. `codeBlocks`, `math`, `diagrams`, `callouts`, `footnotes`, `tasks`
5. `embeds` (with `media/*`), `pagePreview`
6. `properties` (all of `editor/properties`, the sheet HTML, type store keyed
   by vault root)
7. `tables` (split `controller.ts` into selection, keyboard, menu and edit
   projection modules, each under 400 lines)
8. `inlineTitle` (rename and view transfer)
9. `tags` (inline part), `suggest` (framework plus link, heading and tag
   sources), `search` (query blocks; file listing through the vault stub)
10. `pasteHtml`, `copyForAgent`, `markers` (generalized from
    `query-annotations.ts`)

For each plugin:

- manifest, README, settings and contributions through the generator;
- unit tests for its logic (ported source unit tests, plus new ones for code
  that has none);
- a kernel-level toggle unit test: disabling the plugin removes its
  renderers, post-processors, commands and RPC handlers, and enabling it adds
  them again;
- its section in `docs/MANUAL_TEST_PLAN.md`, drawn from its retired browser
  and native scenarios (`table.spec.ts`, `table-drag.spec.ts`,
  `property-*.spec.ts`, `file-title.spec.ts`, `suggest.spec.ts`,
  `source-links.spec.mts` and the native specs), including turning the plugin
  off and on in Settings.

Accept: every plugin above is delivered with the items listed; `pnpm check`
and the smoke suites pass; every browser and native ledger row is retired
with the policy reason and reflected in the manual test plan.

## Readability pass (after Phase 4 step 7, before step 8)

Added on 8 October 2026, after the owner reviewed the code: files were split
to meet the size limits, but most long source functions were moved unchanged,
and the tables controller was spread across files as `this:` functions. The
owner has added Prettier, the ESLint limits in AGENTS.md ("Code norms") and
the backlog `eslint.legacy.mjs` (86 files: 66 with functions over 60 lines,
33 over complexity 15, 13 with more than 4 parameters, 19 with nested
ternaries, 1 nested too deeply, 6 with the `this:` pattern).

1. Commit the owner's uncommitted tooling change as it is (Prettier and
   ESLint configuration, `eslint.legacy.mjs`, `AGENTS.md`, `DESIGN.md` and
   this section, the formatting and automatic fixes, and the kernel size
   budget raised to 1,000 formatted lines). Review it first; if something is
   wrong, fix it in a separate commit. Message: "Code norms: formatting,
   lint limits and readability backlog".
2. Rewrite the backlog, one plugin or module per commit ("Readability:
   tables"), worst first:
   - `tables`: replace the `this: TableController` functions with
     collaborators that each receive only the state they need (selection,
     keyboard, clipboard, menu, edit projection), so that a reader can follow
     a keystroke without opening every file;
   - `properties` (`controls`, `chips`, `lists`), `pagePreview` (`controller`);
   - `host/workbench.ts`, the `editor` and `footnotes` `apply` functions;
   - `markdown/search/evaluate.ts`, `markdown/metadata/footnote-extract.ts`;
   - everything else in `eslint.legacy.mjs`.
     Remove each file from the backlog as it complies. When every list is
     empty, delete `eslint.legacy.mjs` and the backlog block in
     `eslint.config.mjs`.
3. Rewrite every plugin README to the template in AGENTS.md, and move status
   lines from READMEs into the phase records. Add why-comments where a reader
   would otherwise have to rediscover an invariant (start with the kernel's
   fiber generations and the Context proxy).
4. Rewrites preserve behaviour. Extracted pure logic gets unit tests; the
   unit test count never goes down. A bug found while rewriting gets its own
   commit with a unit test. Run `pnpm check` before every commit and the
   browser smoke suite before every commit that touches webview code.
5. Add a "Readability pass regressions" section to `docs/MANUAL_TEST_PLAN.md`
   listing each rewritten plugin and the existing scenarios the owner should
   rerun for it.

Accept: `eslint.legacy.mjs` is gone; any inline `eslint-disable` added has a
reason and is listed in the record; READMEs follow the template; `pnpm check`
and the smoke suites pass; a dated record "Readability pass — <date>" gives
the backlog counts before and after per rule, the files rewritten, bugs
found, and the unit test count before and after.

## Phase 5 — Vault index and host features

**Owned by Claude, in parallel (added 8 October 2026).** Claude implements
this phase on the branch `claude/phase5-vault` in the worktree
`~/Code/vscode-markdown-workbench-phase5` and merges it into `main` when its
record "Phase 5 (completed)" is written. Codex does not work on Phase 5 and
does not edit that worktree or branch. Build Phase 4's `suggest`, `tags` and
`search` against the `VaultIndex` interface in `src/plugins/vault/api.ts`;
the stub keeps working until the real index replaces it behind the same
interface. Do not change that interface: if you need more from the vault,
record what under "Known issues". When Phase 4 is complete and Phase 5 is not
yet on `main`, end the run with your summary instead of starting Phase 6.

- `vault` (DESIGN §12): file map, unique-basename lookup, worker parsing,
  persistence, link maps with incremental re-resolution, open-document
  overlay, ignore rules, `vault/changed` and `vault/resolved`.
- Move `resources`, `suggest` sources, `tags` search and `search` file listing
  to the index, and delete the stub.
- Unresolved-link styling (`links`).
- Host views: `outline` (tree view and `DocumentSymbolProvider`), `backlinks`
  (with unlinked mentions and status bar count), `outgoingLinks`, `tags` view.
- `linkUpdates`, `quickSwitcher`, `wordCount`.

Accept: link-resolution table tests for each step of DESIGN §12.3; unit
tests for incremental re-resolution, persistence round trip and the
open-document overlay (in-memory file system); a unit test that a rename
produces one `WorkspaceEdit` rewriting links in other notes while keeping
aliases and subpaths; a script (`scripts/measure-vault.ts`) that indexes a
generated 10,000-note vault and reports the longest host block and warm-start
time, with results in the phase record; manual test plan sections for the
views, quick switcher, rename and word count.

## Phase 6 — Commands, settings and Obsidian parity pass

- Every command in DESIGN §14 is registered and routed. Unit tests check that
  each manifest command maps to a registered webview or host command, and
  test the pure editing commands (formatting, headings, lists, swap lines) on
  `EditorState` without a browser.
- Every setting in DESIGN §15 exists with Obsidian's default and is read
  through the plugin config.
- Leave every "verify" key binding unbound and list it in the manual test
  plan for the owner to confirm in Obsidian.
- Start `docs/PARITY.md` (DESIGN §21.4) with one row per behaviour, status
  "not observed" until the owner's computer-use pass.

Accept: `pnpm check` confirms contributions and command routing; every
command and setting appears in the manual test plan; parity rows exist for
every behaviour in §13–§15.

## Phase 7 — Public API v1

- `src/host/api/types.ts` (DESIGN §18.1), the frozen facade, external host
  plugins in an isolated context (§18.2), markers (§18.3), selection and
  title actions and code block processors (§18.4).
- `API.md` written like PDF Workbench's, with a complete example external
  plugin that sets markers and claims a link scheme.
- `dist/api/` declarations from the same typechecked source.

Accept: unit tests drive the API facade against `vscode-fake` and cover every
member, including two panels of one note, a dirty document, a stale
selection, plugin disable and re-enable, external plugin isolation (no access
to internal services) and marker mapping across edits. No probe extension.

## Phase 8 — Packaging, documentation and hand-over for acceptance

- `pnpm package` produces a VSIX; `.vscodeignore` allowlist;
  `THIRD_PARTY_NOTICES.md`.
- Run the native smoke test once against the packaged VSIX.
- README, API.md, CAPABILITIES.md and CHANGELOG.md. Screenshots are optional.
- Finish `docs/MANUAL_TEST_PLAN.md`: every plugin, command and setting, the
  API example from API.md (a sample external plugin under
  `test/fixtures/sample-plugin/` the owner can install), and how to install
  the VSIX into an isolated profile for testing.

Accept: the VSIX builds and the native smoke passes against it; the ledger has
no `todo` rows; the manual test plan covers DESIGN §13–§18; documentation
matches behaviour.

## Phase 9 — Owner acceptance (not Codex)

The owner tests the VSIX with computer use against `docs/MANUAL_TEST_PLAN.md`
and fills `docs/PARITY.md` against the live Obsidian reference. Fixes found
there become follow-up work. Performance measurement (DESIGN §20) and the
webview-module import-map prototype (§18.5) are deferred.

## Source → destination map

Paths on the left are under `packages/markdown-editor/` unless they start with
`vscode-extension/` (meaning `packages/vscode-extension/`). "split" means the
file's parts go to the listed places.

### shared and markdown

| Source                                                  | Destination                                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/protocol.ts`                                | split: `src/shared/rpc/*`, `src/shared/document/wire.ts`, per-plugin `protocol.ts`, view-state schema in `plugins/editor/protocol.ts` |
| `src/shared/authority.ts`                               | `src/shared/document/authority.ts`                                                                                                    |
| `src/shared/source-coordinates.ts`                      | `src/shared/document/coordinates.ts`                                                                                                  |
| `src/shared/positions.ts`                               | `src/shared/positions.ts`                                                                                                             |
| `src/shared/match.ts`                                   | replaced by `src/shared/fuzzy.ts`                                                                                                     |
| `src/shared/media.ts`                                   | `src/shared/media-kinds.ts`                                                                                                           |
| `src/shared/tag.ts`                                     | `src/markdown/tags/grammar.ts`                                                                                                        |
| `src/shared/tag-tree.ts`                                | `src/markdown/tags/tree.ts`                                                                                                           |
| `src/shared/task.ts`                                    | `src/markdown/tasks.ts`                                                                                                               |
| `src/shared/property-types.ts`                          | `src/markdown/properties/types.ts`                                                                                                    |
| `src/shared/host-event.ts`                              | `src/webview/transport.ts` (it uses `window`)                                                                                         |
| `src/shared/edit-group.ts`                              | `src/plugins/document/input-groups.ts` (webview)                                                                                      |
| `src/markdown/syntax.ts`                                | split: `src/markdown/dialect/{frontmatter,math,wiki,tags,footnotes,highlight,comments}.ts`                                            |
| `src/markdown/parse.ts`                                 | `src/markdown/dialect/index.ts`                                                                                                       |
| `src/markdown/fragments.ts`                             | `src/markdown/metadata/{headings,fragments}.ts`                                                                                       |
| `src/markdown/footnotes.ts`                             | `src/markdown/metadata/footnotes.ts`                                                                                                  |
| `src/markdown/tags.ts`                                  | `src/markdown/metadata/tags.ts`                                                                                                       |
| `src/markdown/render.ts`                                | split: `src/markdown/html/*`; `renderProperties` → `src/plugins/properties/sheet-html.ts`                                             |
| `src/markdown/properties.ts`                            | split: `src/markdown/properties/{frontmatter,values,edits}.ts`                                                                        |
| `src/markdown/property-order.ts`                        | `src/markdown/properties/order.ts`                                                                                                    |
| `src/markdown/paste.ts`                                 | `src/plugins/pasteHtml/convert.ts` (needs the DOM)                                                                                    |
| `src/markdown/icons.ts`                                 | `src/webview/ui/icons.ts`                                                                                                             |
| `src/table/model.ts`, `operations.ts`                   | `src/markdown/tables/{model,operations}.ts`                                                                                           |
| `src/search/query.ts`, `evaluate.ts`, `canvas-model.ts` | `src/markdown/search/{query,evaluate,canvas}.ts`                                                                                      |
| `src/search/worker.ts`                                  | `src/workers/search.ts`                                                                                                               |
| `src/media/webm.ts`                                     | `src/plugins/embeds/webm.ts`                                                                                                          |

### host

| Source                                                            | Destination                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/host/document-session.ts`                                    | split: `src/plugins/document/{session,save}.ts`; link opening → `plugins/links/open.ts`; task edits → `plugins/tasks/host.ts`; tags → `plugins/tags/host.ts`; suggest → `plugins/suggest/host.ts`; search → `plugins/search/host.ts`; clipboard → `plugins/editor/clipboard.ts` |
| `src/host/undo-groups.ts`                                         | `src/plugins/document/undo-groups.ts`                                                                                                                                                                                                                                           |
| `src/host/resources.ts`                                           | `src/plugins/resources/host.ts` (containment); resolution → `plugins/vault`                                                                                                                                                                                                     |
| `src/host/suggestions.ts`                                         | `src/plugins/suggest/sources.ts` over the vault index                                                                                                                                                                                                                           |
| `src/host/tag-search.ts`                                          | `src/plugins/tags/search.ts` over the vault index                                                                                                                                                                                                                               |
| `src/host/query-session.ts`                                       | `src/plugins/search/session.ts`                                                                                                                                                                                                                                                 |
| `src/search/runner.ts`                                            | `src/plugins/search/worker-client.ts`                                                                                                                                                                                                                                           |
| `src/host/property-types.ts`                                      | `src/plugins/properties/type-store.ts` (scope = vault root)                                                                                                                                                                                                                     |
| `vscode-extension/src/markdown/provider.ts`                       | split: `src/plugins/editor/{provider,panels,panel,view-transfer}.ts`; annotations → `plugins/markers`; property types → `plugins/properties/host.ts`; selection capture → `plugins/copyForAgent/host.ts`                                                                        |
| `vscode-extension/src/markdown/rename-note.ts`                    | `src/plugins/inlineTitle/rename.ts`                                                                                                                                                                                                                                             |
| `vscode-extension/src/markdown/webview-html.ts`                   | `src/plugins/editor/webview-html.ts`                                                                                                                                                                                                                                            |
| `vscode-extension/src/markdownSymbols.ts`                         | rewrite: `src/plugins/outline/host.ts` (Markdown parts only)                                                                                                                                                                                                                    |
| `vscode-extension/src/backlinksProvider.ts`                       | rewrite: `src/plugins/backlinks/host.ts`                                                                                                                                                                                                                                        |
| `vscode-extension/src/linkProvider.ts`                            | rewrite: `src/plugins/links/document-links.ts` (plain text editor)                                                                                                                                                                                                              |
| `vscode-extension/src/agentClipboard.ts`                          | `formatMarkdownAgentReference` only → `src/shared/agent-reference.ts`                                                                                                                                                                                                           |
| `vscode-extension/src/selectionHandoff.ts`                        | Markdown copy path only → `src/plugins/copyForAgent/host.ts`                                                                                                                                                                                                                    |
| `vscode-extension/src/wikiLinks.ts`, `localLinkTargetResolver.ts` | not ported (replaced by `vault`)                                                                                                                                                                                                                                                |

### webview

| Source                                                                                    | Destination                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/editor/main.ts`, `webview.ts`                                                        | `src/webview/{main,vscode-api}.ts`                                                                                                                                                                                                                                                                |
| `src/editor/app.ts`                                                                       | split: `src/webview/bootstrap.ts`; extension assembly → `plugins/editor/webview.ts`; link clicks → `plugins/links/clicks.ts`; annotations → `plugins/markers/webview.ts`; reveal → `plugins/editor/reveal.ts`; tasks → `plugins/tasks/webview.ts`; Cmd/Ctrl+; → `plugins/properties` manifest key |
| `src/editor/sync.ts`, `input-groups.ts`                                                   | `src/plugins/document/{sync,input-groups}.ts`                                                                                                                                                                                                                                                     |
| `src/editor/chrome.ts`, `theme.ts`, `keymap.ts`                                           | `src/plugins/editor/{chrome,theme,keymap}.ts`; `leaveBlockSource` → `plugins/livePreview/escape.ts`                                                                                                                                                                                               |
| `src/editor/presentation.ts`, `view-state.ts`                                             | `src/plugins/editor/{presentation,view-state}.ts` (outline panel parts removed)                                                                                                                                                                                                                   |
| `src/editor/document-tree.ts`                                                             | `src/plugins/livePreview/document-tree.ts`                                                                                                                                                                                                                                                        |
| `src/editor/hybrid-inline.ts`                                                             | split: `plugins/livePreview/inline.ts` (engine and basic syntax); `TagWidget` → `plugins/tags`; `TaskBox` → `plugins/tasks`; footnotes → `plugins/footnotes`; wikilinks and links → `plugins/links`; `InlineWidget` for math, embeds and images → owning plugins                                  |
| `src/editor/hybrid-blocks.ts`                                                             | split: `plugins/livePreview/{block-index,block-decorations,block-widget,reveal}.ts`; properties display → `plugins/properties`; table branch → `plugins/tables`; footnote branch → `plugins/footnotes`                                                                                            |
| `src/editor/rendered-position.ts`                                                         | `src/plugins/livePreview/rendered-position.ts`                                                                                                                                                                                                                                                    |
| `src/editor/render/content.ts`, `context.ts`, `sanitize.ts`, `clicks.ts`, `disclosure.ts` | `src/plugins/render/*`; disclosure → `plugins/callouts`                                                                                                                                                                                                                                           |
| `src/editor/render/embeds.ts`                                                             | `src/plugins/embeds/post-process.ts`                                                                                                                                                                                                                                                              |
| `src/editor/render/search-blocks.ts`                                                      | `src/plugins/search/webview.ts`                                                                                                                                                                                                                                                                   |
| `src/editor/render/tasks.ts`                                                              | `src/plugins/tasks/post-process.ts`                                                                                                                                                                                                                                                               |
| `src/editor/render/typeset.ts`                                                            | split: `plugins/math`, `plugins/diagrams`, `plugins/codeBlocks`                                                                                                                                                                                                                                   |
| `src/editor/math.ts`                                                                      | `src/plugins/math/mathjax.ts`                                                                                                                                                                                                                                                                     |
| `src/editor/code-source.ts`, `code-highlight.ts`, `code-selection.ts`                     | `src/plugins/codeBlocks/*`                                                                                                                                                                                                                                                                        |
| `src/editor/footnote-widget.ts`                                                           | `src/plugins/footnotes/reference-widget.ts`                                                                                                                                                                                                                                                       |
| `src/editor/properties/*`                                                                 | `src/plugins/properties/*`                                                                                                                                                                                                                                                                        |
| `src/editor/file-title.ts`                                                                | `src/plugins/inlineTitle/webview.ts`                                                                                                                                                                                                                                                              |
| `src/editor/suggest.ts`                                                                   | `src/plugins/suggest/webview.ts`                                                                                                                                                                                                                                                                  |
| `src/editor/link-preview.ts`                                                              | `src/plugins/pagePreview/webview.ts`                                                                                                                                                                                                                                                              |
| `src/editor/outline.ts`                                                                   | split: heading folding → `plugins/folding`; heading index → `src/markdown/metadata/headings.ts`; panel → removed (DESIGN §13 outline)                                                                                                                                                             |
| `src/editor/clipboard.ts`                                                                 | split: `plugins/editor/clipboard.ts`; property routing → `plugins/properties/clipboard.ts`; HTML paste → `plugins/pasteHtml`                                                                                                                                                                      |
| `src/editor/markdown.ts`                                                                  | split: `autoPairing` → `plugins/autoPair`; `wrapSelection`, `clearInlineFormatting` → `plugins/formatting`                                                                                                                                                                                        |
| `src/editor/vim.ts`                                                                       | `src/plugins/vim/webview.ts`                                                                                                                                                                                                                                                                      |
| `src/editor/query-annotations.ts`                                                         | `src/plugins/markers/webview.ts` (generalized)                                                                                                                                                                                                                                                    |
| `src/editor/resources.ts`                                                                 | `src/plugins/resources/webview.ts` (RPC client)                                                                                                                                                                                                                                                   |
| `src/editor/menu.ts`, `edge-scroll.ts`                                                    | `src/webview/ui/{menu,edge-scroll}.ts` (`menu` service from `editor`)                                                                                                                                                                                                                             |
| `src/editor/styles/*.css`                                                                 | each stylesheet to its plugin; `base.css` and `markdown.css` (basic syntax) stay core                                                                                                                                                                                                             |
| `src/table/*` (except model and operations)                                               | `src/plugins/tables/*`; `controller.ts` split                                                                                                                                                                                                                                                     |
| `src/search/client.ts`                                                                    | `src/plugins/search/client.ts`                                                                                                                                                                                                                                                                    |
| `src/media/image.ts`, `image-dialog.ts`, `image-dialog.css`                               | `src/plugins/embeds/*`                                                                                                                                                                                                                                                                            |

### tests, scripts and fixtures

| Source                                                                                                     | Destination                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `test/*.test.ts`                                                                                           | `test/unit/**` or beside the owning plugin                                     |
| `test/browser-host.ts`                                                                                     | `test/browser/fake-host.ts` (new RPC)                                          |
| `test/editor-harness.ts`, `page-server.ts`, `browser-setup.ts`                                             | `test/browser/{harness,page-server,setup}.ts`                                  |
| `test/*.spec.ts`, `source-links.spec.mts` (browser)                                                        | not ported; scenarios go into `docs/MANUAL_TEST_PLAN.md`                       |
| `test/vscode-integration.ts`                                                                               | not ported; its document-session cases become unit tests against `vscode-fake` |
| `test/performance-fixtures.mts`, `scripts/measure-editor.ts`                                               | deferred (Phase 9)                                                             |
| `test/fixtures/*`                                                                                          | `test/fixtures/media/` (for manual-test notes)                                 |
| `vscode-extension/test/vscode-e2e/{markdown,properties,file-title,rename-state,obsidian-commands}.spec.ts` | not ported; scenarios go into `docs/MANUAL_TEST_PLAN.md`                       |
| `vscode-extension/test/vscode-e2e/fixtures/test-vault`                                                     | `test/fixtures/vault` (add `.obsidian/`; remove LLM Wiki files)                |
| `scripts/build.mjs`, `prism.mjs`                                                                           | `scripts/build.mjs` (all outputs), `scripts/prism.mjs`                         |

## Test ledger

`docs/TEST_LEDGER.md` has one row per source test or scenario:

| Source            | Title                               | Status    | Destination or reason                         |
| ----------------- | ----------------------------------- | --------- | --------------------------------------------- |
| `browser.spec.ts` | "plain click opens a rendered link" | ported    | `test/browser/links.spec.ts`                  |
| `match.test.ts`   | "ranks prefix matches first"        | rewritten | `src/shared/fuzzy.test.ts` (Obsidian scoring) |

Statuses: `todo`, `ported`, `rewritten` (same behaviour, new API), `changed`
(behaviour changed on purpose; cite DESIGN), `retired` (cite the reason, for
example an LLM Wiki-only behaviour). Phase 8 cannot finish with `todo` rows.

## Phase record template

```markdown
### Phase N — <name>, <date>

Delivered: <one paragraph>.
Checks: `pnpm check` (<unit count> passed), `pnpm test:browser` (<n>/<n>),
`pnpm test:vscode` (<n>/<n> or not run: reason).
Ledger: <ported>/<rewritten>/<changed>/<retired>/<todo> counts.
Deviations from DESIGN.md: <none, or what and why>.
Known issues: <list, with the failing test or observation>.
```

## Phase records

### Host GUI BH-017 — Callout title click folds again, 2026-10-22

Foldable callout titles (`.callout-title-text` / `.callout-icon`) toggle
disclosure again, matching Obsidian and the Callouts.md fixture. #233 had made
title clicks reveal source via `editSummary: true` while `bindDisclosure`
swallowed the toggle; body/padding and the Edit button still reveal and select
the whole callout. Coverage: disclosure unit + keyboard-widget-input browser
(BH-017 title toggle; non-foldable title and body still edit).

### Host GUI R8 — Keyboard input into rendered math and callouts, 2026-10-19

Rendered-source clicks now hand both the CodeMirror selection and the native
browser selection to the same source range. A repeated display-preview click
could leave the native caret in the widget while CodeMirror still cached the
previous formula selection; subsequent selection/input then used a fence or
neighboring offset. Completed block clicks thaw pointer reveal in that same
transaction, before immediate input, so the deferred thaw cannot reselect the
first typed character. Inline widgets also retain their native selection-change
events. Math selects only its body, preserving the dollar delimiters. Vim's
first `i` after an explicit widget selection exits its automatic visual mode
at the source head and goes through its ordinary insert mapping; ordinary
visual text objects retain their behavior.

Callout body/padding clicks reveal and select the whole callout source so
typing replaces it (Obsidian replacement path). Foldable titles toggle
disclosure (restored in BH-017); a separate fold button also toggles.
Links and controls retain their clicks. Source selection, repeated math
clicks, typing, the Vim handoff and callout editing/disclosure have focused
unit and browser coverage.

Validation: markdown unit + full Chromium browser suite green on this
branch; Host GUI retest remains for the parent session. R8 plan/results live
under `/workspace/plans/lumiere-pr83-host-gui/`.

### Properties chip removal reconciliation — 2026-10-16

Delivered: list rows retain focused add-input and chip-editor drafts only. A
focused remove button no longer keeps stale chips after the authoritative YAML
loses an item. `title` keeps its existing behavior.

Coverage: a focused remove-button unit fails on the previous guard and passes
with the fix, checking that reconciliation replaces two tag chips with one.
Companion units preserve nonempty add-input and chip-editor drafts. No source
tests were ported and no browser/native scenarios were added.

Checks: Node 22 under the shared suite lock: `pnpm check` passes (1,794 unit
passes, 23 intentional Cordis skips), the requested
`properties-parity.spec.ts` passes (1/1), full Chromium passes (276/276), and
native VS Code 1.142.0 passes (23/23) on a private Xvfb display with
`MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1`. The first native attempt could not start
because an incomplete cached runtime lacked `out/main.js`; retrying with a
complete cached runtime passed. No VSIX, push, PR, merge or publication.

### Properties editability and click parity — 2026-10-16

Delivered: nested maps/lists and block values keep their raw YAML drafts when
possible, with a standalone serialized fallback for settable values whose slices
cannot parse independently (for example, aliases defined in another property).
Tagged, recursive and unsupported values show a Source mode message instead of
read-only chips. Blank row/value clicks focus the existing value editor while
native caret placement, pill actions, links and row/text selection are preserved.
The key column is wider and responsive, with constrained ellipsis and full-name
tooltips. `title` remains an ordinary editable text property. Sources keeps its
custom stacked rows above YAML, including an empty list.

Coverage: unit regressions for maps/lists of maps, independent draft fallback,
committing resolved aliases, raw comment/quote/exact-number preservation,
unsupported values, current-source control enablement, title visibility,
long key identity and click routing. Updated the plugin README, parity inventory
and owner manual scenarios. No browser/native coverage was added or ported.

Checks: focused properties/YAML/Sources units pass (133/133). The committed
implementation at `0377e84` passes `pnpm check:full` sequentially under the shared
suite lock with Node 22.20.0: format/lint/typecheck/contributions green, 1,769 unit
passes and 23 intentional Cordis skips, Chromium 276/276, native VS Code 1.142.0
23/23. Native checks use a private Xvfb display and the isolated unpackaged
harness (no VSIX). No browser/native scenarios were added.
The pinned `~/Code/human-learning` checkout is unavailable; no source repository
or other worktree was modified. GUI Obsidian↔MW side-by-side verification is
VERIFY-NEEDED and owned by Grok Bot computerUse. A serialized fallback may lose
formatting or numeric precision on commit; verbatim drafts remain preferred.

### Phase 0 — Repository, 2026-10-07

Delivered: single-package pnpm toolchain adapted from PDF Workbench, strict
pure/host/webview/plugin/worker TypeScript projects, import-boundary linting,
negative platform-import checks, all five build outputs (stub entries), and a
reproducible source ledger with raw runner evidence. The pinned archive's 106
unit tests passed while inventorying; Playwright listed 293 browser and 47
Markdown native scenarios. Source repositories were read only.
Checks: `pnpm install` passed; `pnpm check` (5 unit tests passed),
`pnpm test:browser` (1/1 build smoke), `pnpm build` passed as part of that
command; `pnpm test:vscode` (not run: no native behaviour in this phase).
Ledger: 0/0/0/0/446 (ported/rewritten/changed/retired/todo).
Deviations from DESIGN.md: use the available pnpm 10.28.2, pinned in the package,
instead of the template's pnpm 12.9.1. Archive the source test helpers as well
as the listed directories because `source-links.spec.mts` imports them.
All §25 recommended defaults are adopted. Pure projects map platform modules
to a deliberately invalid fixture because `types: []` alone does not prohibit
an explicit `vscode` import.
Known issues: no editor implementation yet (scheduled Phase 3). Native test
command has no scenarios until native behaviour is introduced. Dependency
install left optional signing/keychain native build scripts disabled; no
signing or publishing is performed.

### Phase 1 — Kernel, schema and RPC, 2026-10-07

Delivered: 608-line dependency-free kernel, plugin and Service fibers, required
and optional injection, replaceable service stacks, async lifecycle rollback,
LIFO effects and child disposal, all five event modes with listener isolation,
configuration schemas and JSON Schema output, and namespaced validated RPC with
request/response/notifications/cancellation, deadlines and channel disposal.
Conformance includes withdrawal during async loading and late registration after
disposal. A Chromium test runs the same kernel source. README documents semantics.
Checks: `pnpm check` (29 unit tests passed), `pnpm test:browser` (2/2),
`pnpm test:vscode` (not run: pure infrastructure, no native behaviour).
Ledger: 0/0/0/0/446 (ported/rewritten/changed/retired/todo).
Deviations from DESIGN.md: service publication is atomic after successful apply;
optional injection changes restart consumers. Root Context has no owning fiber.
RPC cancellation and clock interfaces are platform-neutral injected adapters.
These decisions prevent partial async providers and keep pure layers platform-free.
Known issues: external API service isolation remains scheduled for Phase 7;
no editor implementation until Phase 3.

### Phase 2 — Pure layers, 2026-10-07

Delivered: document authority and LF/source coordinates, position/media helpers,
Markdown agent-reference formatter, independently implemented fuzzy scoring,
one shared Lezer dialect and CodeMirror language support, unified cached metadata,
HTML renderer factory with syntax modules, YAML parsing/value/structural edits,
table model/operations, search query/evaluation, tags, tasks and footnotes.
Metadata backs headings, fragments, tags and footnotes and includes link ranges,
reference links, embeds, YAML links, blocks, aliases, sections and task items.
All new production modules are below 400 lines. Renderer configuration isolation
and the pure layers are exercised in Chromium as well as unit tests.
Checks: `pnpm check` (118 unit tests passed), `pnpm test:browser` (3/3),
`pnpm test:vscode` (not run: no native behaviour).
Ledger: 78/4/2/0/364 (ported/rewritten/changed/retired/todo); total 448, including
two additional Markdown-only adapter tests from `agentClipboard.test.mjs`.
Deviations from DESIGN.md: property sheet HTML and open-source Lucide icon
helpers are staged in their destination modules early to retain the source's
property rendering tests; no properties plugin is registered yet. Fences use
`data-fence` and encoded `data-source` rather than source-specific diagram/query
attributes, per §10.3. The fuzzy scorer uses the study's stated formula and CJK
tokenization; exact live-reference parity is reserved for the parity audit.
The tag suite's mixed grammar/RPC row remains todo until its original RPC
assertions can target the Phase 4 channel; passing grammar assertions alone do
not complete that row. The remaining protocol, host, UI and folding tests remain
scheduled with their owners. Ledger regeneration now preserves existing statuses
and supplementary adapter rows.
Known issues: live-reference fuzzy tie/range parity is not observed; no native
editor yet. Attachment and platform-specific agent references remain host work.

### Phase 3 — Core plugins and a working editor, 2026-10-07

**Incomplete — acceptance criteria not met; phases 4–9 have not started.**

Delivered: host and webview bootstraps and core manifests; one native-authority
session per document; validated RPC per panel; input/undo groups, strict final
save flushing and serialized document actions; a working CodeMirror editor;
owned compartments and precedence slots; basic inline Live Preview and a block
renderer registry; Source mode; sanitized rendering service; menu service;
per-view selection, mode and anchored-scroll capture/restore/persistence;
identity-based view-transfer helpers; contained resources and a temporary
resolver behind `VaultIndex`. The webview transport rejects embedded-site
messages. The native harness packages and installs only into its generated
`/tmp/markdown-workbench-e2e-*` profile, extensions directory and home.

Checks: `pnpm check` (137 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1 new installed-extension smoke on VS Code 1.140.0).
The native smoke types, saves and undoes through the actual TextDocument.
These are the implemented test subset, not the full source suites. Final logs:
[unit/lint/types](docs/checks/phase3-check.txt),
[browser](docs/checks/phase3-browser.txt),
[native](docs/checks/phase3-native.txt).

Ledger: 85/12/2/0/349 (ported/rewritten/changed/retired/todo), total 448.
No source scenarios were retired or silently dropped.

Deviations from DESIGN.md: temporary vault snapshots are scoped to panel
contexts; Phase 5 must replace these with shared per-vault indexes. Internal
platform-neutral contracts carry URI strings; the workbench converts them to
VS Code Uri objects. The native harness is introduced earlier than Phase 8 to
validate native work immediately. Pure metadata fields are composed explicitly
with the Live Preview document-tree field in the rewritten source tests. A
strict document flush follows the error-isolating `document/willSave` hook so
listener isolation cannot accidentally permit a stale save. The kernel Proxy
reserves `then` for Promise assimilation. Fuzzy matching now preserves original
UTF-16 ranges across Unicode normalization and tokenizes CJK after Latin text.

Known issues / acceptance gate:

- `keystroke-fuzz.spec.ts` and `command-fuzz.spec.ts` are not ported. No claim is
  made for the required 18,112 edits or 128 Vim sequences. Their editing and
  command adapters still need migration to the service model.
- The remaining core portions of `integration.spec.ts`, `view-state.spec.ts`
  and `browser.spec.ts` are not fully migrated. Renderer/clipboard interaction,
  structural block motion and complete view-transfer regressions are missing.
- The generic rendering pipeline is present, but all source block-rendering
  integration is not complete. Feature plugins cannot yet be treated as a
  verified drop-in migration over this engine.
- Resource resolution is a temporary snapshot, not a live vault index; file
  refresh, metadata, root-marker discovery and the worker are Phase 5 work.
- The source's native suite, public API, complete plugin configuration/toggling,
  Obsidian observations, packaging notices and performance budgets remain in
  their later phases. No `verify` binding has been added.

Stopping reason: the remaining core migration and regression adapters were not
completed in this run, so Phase 3 cannot be accepted. The passing focused tests
and native smoke do not substitute for its missing acceptance coverage. Later
feature phases depend on the unfinished engine integration; they were not
started. Next: finish Phase 3's source interaction ports and fuzz harnesses,
retain their original operation counts, run the ordered checks, then proceed
to Phase 4. This record is not a claim of an external/environmental blocker.

### Phase 3 (completed) — Core plugins, 2026-10-07

Delivered: core code/HTML/rule block rendering through the registry and shared
render service; widget-owned async render-pass disposal; renderer precedence
for feature overrides; structural arrow motion and EOF-safe Escape; editor
clipboard service over validated host RPC; persistence on mode reconfiguration.
Added unit coverage for registry add/remove, kernel disposal, Source switching,
reveal boundaries, block motion, clipboard RPC, version-checked view capture,
independent panels, fold replacement and clamped selection/scroll restoration.
Added a disposable core vault fixture and docs/MANUAL_TEST_PLAN.md. Included the
owner's AGENTS.md, DESIGN.md and implementation/testing-policy edits unchanged.

Checks: `pnpm check` (144 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, packaged extension in isolated /tmp profile).
Logs: docs/checks/phase3-completed-{check,browser,native}.txt.
Ledger: 83/8/2/340/15 (ported/rewritten/changed/retired/todo), total 448.
All 340 browser/native rows, including previously ported smoke scenarios and
fuzzers, are retired with the owner's policy reason. Existing smoke tests
remain unchanged; remaining unit rows belong to later feature work.

Deviations from DESIGN.md: clipboard is exposed on the editor service; focused
property routing and HTML conversion remain owned by their Phase 4 plugins.
At EOF Escape uses the preceding line; a block occupying the whole document
has no outside position and the command falls through. Feature renderer
registrations take precedence over basic core renderers. No Obsidian observation
or fuzz-count claim is made. Temporary per-panel vault snapshots remain until
Phase 5, as recorded previously.
Known issues: owner manual acceptance is not run. Advanced block widgets,
rename orchestration, properties clipboard and folding controls require their
Phase 4 plugins; core transfer primitives and generic rendering are ready.

### Phase 4 — Feature plugins (incomplete), 2026-10-07

**Incomplete — acceptance criteria not met; Phases 5–8 have not started.**

Delivered: folding (heading/indent config, commands, fold service), lineNumbers,
indentGuides, spellcheck, autoPair (independent brackets/Markdown options),
smartLists, setting-backed Vim and formatting commands. Each has a manifest and
README. Added generated resource-scoped feature/config settings and keybindings,
serialized webview feature reconciliation, host configuration notifications,
active-panel context keys, and owned host command registration/removal. Feature
off/on tests exercise each implemented plugin's compartments and commands.
Added pure editing, folding, indentation, pair configuration, settings queue and
host routing tests, including switching between two panels. Ported the source's
remaining clear-inline-formatting unit test unchanged. Fixed malformed fold
range validation, persistent folded ranges and spellcheck precedence.

Checks (in order): `pnpm check` (161 unit tests passed),
`pnpm test:browser` (14/14), `pnpm test:vscode` (1/1, freshly packaged VSIX,
VS Code 1.140.0, isolated /tmp profile, extensions and home).
Logs: docs/checks/phase4-incomplete-{check,browser,native}.txt.
The browser fake-host handshake was updated for feature settings; no smoke
scenario was added or weakened. Source repositories were read only.
Ledger: 84/8/2/340/14 (ported/rewritten/changed/retired/todo), total 448.
The 14 remaining rows are unit cases, not browser/native/fuzzer scenarios.
Manual test plan now includes each delivered feature's setup, steps, expected
result, settings, commands and off/on behavior. Those manual scenarios are not run.

Deviations from DESIGN.md:

- The current preset is selected at editor creation; changing the preset needs
  reopening the editor. Individual feature enablement/config changes are live.
- The codemirror-vim library exposes no public removal API for ex definitions.
  Their callbacks become inert when the fiber stops and are replaced on the
  next enable. Its undo/redo/save hooks are restored on disposal. This limit is
  documented in the Vim README; no workspaceState setting is used.
- The editor retains the fold state field so persisted ranges can restore
  before feature loading. The folding plugin owns controls and clears folds
  when disposed.

Known issues and missing acceptance work:

- Phase 4 steps 3–10 remain undelivered: links; codeBlocks/math/diagrams/
  callouts/footnotes/tasks; embeds/pagePreview; structured properties; interactive
  tables; inlineTitle; tags/suggest/search; pasteHtml/copyForAgent/markers.
  Core fences still use the generic Phase 3 renderer, not a feature code editor.
- Source table/controller.ts still needs its required split and service-based
  cell-edit projection. Source property sheets still depend on ContentContext
  callbacks for drafts, clipboard and types. These are runtime behaviors, not
  satisfied by the already-ported pure table/property tests. The adapters and
  rich-widget lifecycle work were not completed in this porting pass; copying
  the modules as-is would violate plugin boundaries and document authority.
- Vim cell mode transfer depends on that table work. Source focus-intent and
  title response unit assertions await inlineTitle/properties protocols. Search
  worker/cancellation and WebM unit cases also remain outstanding.
- The live vault index is still the Phase 3 snapshot stub. Plugin management UI,
  complete command/setting parity, public API and release documentation remain
  in later phases. No live Obsidian parity observation is claimed.

Stopping reason: the Phase 4 acceptance gate is not met by this tested subset.
The missing feature adapters are implementation work, not an external tool or
permission blocker. Later phases depend on them (in particular index-backed
links/suggestions/search, complete contributions, markers and public API), so
this run stops here rather than beginning those dependent phases or claiming
Phase 4 complete. Next implementation step: links (Phase 4 step 3), followed by
the remaining ordered feature ports and their unit/manual coverage. Phase 9
was not started. No push, publication or owner-profile installation occurred.

### Phase 4 progress — Links, 2026-10-07

Delivered: links plugin with wikilink decoration, click rules, insertion/follow/
side commands, fragment navigation, validated host RPC and native navigation
adapter. Native opens and note creation enforce vault and symlink containment.
Other application schemes ask before opening; script/data/command/file schemes
are refused. Host and webview feature registrations follow resource enablement.
Corrected six source ledger rows still exercised by the existing smoke suite.
Checks: `pnpm check` (165 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, isolated packaged profile). Logs:
`docs/checks/phase4-links-{check,browser,native}.txt`.
Ledger: 84/14/2/334/14 (ported/rewritten/changed/retired/todo).
Deviations from DESIGN.md: native navigation is a workbench adapter; plugin
policy stays in links. Dangerous executable schemes are refused outright.
Known issues: Phase 4 steps 4–10 remain, followed by Phases 5–8. Index-backed
unresolved styling, fresh resolution and new-link-format consumers remain
Phase 5 work. Manual acceptance has not run. No phase-completion claim.

### Phase 4 progress — Code Blocks, 2026-10-07

Delivered: codeBlocks plugin, lazy Prism grammars, editable-fence highlighting,
rendered copy and highlighted-click source mapping. Shared Markdown widget helper
and renderer-identity-aware reuse keep plugin replacement correct. Pass cleanup
removes buttons, highlighting and async work. Added offset and toggle unit coverage.
Checks: `pnpm check` (167 unit tests passed), `pnpm test:browser` (14/14).
Native smoke not rerun: no native wiring changed since the links 1/1 result.
Logs: `docs/checks/phase4-codeblocks-{check,browser}.txt`.
Ledger: 84/14/2/334/14; source code-block scenarios remain retired and are covered
by the new manual section.
Deviations: browser smoke setup now uses the production Prism build plugin and
loads the production entry over its existing fixture server so split ESM chunks
resolve. Test count and assertions are unchanged. No source suite was added.
Known issues: Phase 4 step 4 still needs math, diagrams, callouts, footnotes and
tasks; steps 5–10 and Phases 5–8 remain. Owner manual acceptance is not run.

### Phase 4 progress — Math, 2026-10-07

Delivered: lazy MathJax inline/display rendering, graphics sanitization,
reveal-on-caret widgets, inline/block math commands and owned render cleanup.
Checks: `pnpm check` (169 unit tests passed), `pnpm test:browser` (14/14).
Native not rerun: no native wiring change. Logs: `docs/checks/phase4-math-*`.
Ledger: 84/14/2/334/14. Manual math scenarios added, not run.
Deviations: none. Known issues: diagrams, callouts, footnotes and tasks remain in
step 4, then Phase 4 steps 5–10 and Phases 5–8. No phase-completion claim.

### Phase 4 progress — Diagrams, 2026-10-07

Delivered: lazy strict Mermaid rendering, sanitized SVG, language-specific
renderer, serial render queue and cancellation/restoration on disposal.
Checks: `pnpm check` (171 unit tests passed), `pnpm test:browser` (14/14).
Native not rerun: no native wiring change. Logs: `docs/checks/phase4-diagrams-*`.
Ledger: 84/14/2/334/14. Manual diagrams section added, not run.
Deviations: random SVG ID prefixes use getRandomValues (available in the HTTP
smoke harness as well as the native webview), rather than secure-context-only
randomUUID. Known issues: callouts, footnotes and tasks remain in step 4, then
Phase 4 steps 5–10 and Phases 5–8. No phase-completion claim.

### Phase 4 progress — Callouts, 2026-10-07

Delivered: callout rendering, nested/foldable disclosure memory per panel,
presentation persistence, insertion command, owned styles and listener cleanup.
Checks: `pnpm check` (173 unit tests passed), `pnpm test:browser` (14/14).
Native not rerun: no native wiring change. Logs: `docs/checks/phase4-callouts-*`.
Ledger: 84/14/2/334/14. Manual callout scenarios added, not run.
Deviations: none. Known issues: footnotes and tasks remain in step 4, then
Phase 4 steps 5–10 and Phases 5–8. No phase-completion claim.

### Phase 4 progress — Footnotes, 2026-10-07

Delivered: named/inline reference widgets, hover/focus previews, definition
navigation, multiline definition rendering, insertion and render pre-processing
for references inside other blocks. Added explicit renderer ranges and render
revision invalidation so changing definitions or feature enablement refreshes
retained rendered blocks. Random placeholder IDs avoid source markup collisions.
Checks: `pnpm check` (176 unit tests passed), `pnpm test:browser` (14/14).
Native not rerun: no native wiring change. Logs: `docs/checks/phase4-footnotes-*`.
Ledger: 84/14/2/334/14. Manual footnote scenarios include the source's split-view
undo case; no manual acceptance result is claimed.
Deviations: render/preProcess and render/changed are typed lifecycle hooks for
cross-block references. Definition changes invalidate rendered blocks; performance
measurement remains Phase 9. Known issues: tasks remains in step 4, then Phase 4
steps 5–10 and Phases 5–8. Embedded-note footnote context needs integration with
embeds in step 5. No phase-completion claim.

### Phase 4 progress — Tasks, 2026-10-07

Delivered: inline/rendered task checkboxes, checklist commands, exact expected-line
checks and contained native edits for authorized embedded-note sources. Host and
webview handlers stop/restart with the feature. Added command, stale-line,
source-authorization and RPC-lifecycle unit coverage.
Checks: `pnpm check` (181 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, packaged isolated profile). Logs:
`docs/checks/phase4-tasks-{check,browser,native}.txt`.
Ledger: 84/14/2/334/14. Manual task scenarios added; verify keys remain unbound.
Deviations: Resources exposes a host authorization operation for previously
loaded note identities; render context carries an optional embedded document URI.
Known issues: Phase 4 steps 5–10 remain (embeds/pagePreview, properties, tables,
inlineTitle, tags/suggest/search, pasteHtml/copyForAgent/markers), then Phases
5–8. Embedded task UI and footnote source context need step 5 integration.
No owner manual acceptance or phase-completion claim.

### Phase 4 progress — Embeds, 2026-10-07

Delivered: note/heading/block transclusion, circular/depth checks, image inspector,
audio/video with pinned-source WebM recovery, attachment cards and embed insertion.
Embedded render contexts retain source URI/text/line offsets for links, tasks and
footnotes; host source identity is re-authorized before navigation or edits. Native
workspace trust now controls remote rendering. Resource reads see unsaved native
text. Ported both remaining WebM unit tests and fixtures. Formatted this run's
TypeScript into readable statements and kept production modules below 400 lines.
Checks: `pnpm check` (185 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, isolated packaged profile). Logs:
`docs/checks/phase4-embeds-{check,browser,native}.txt`.
Ledger: 86/15/2/333/12. Corrected the retained native typing/save/undo row to
rewritten; historical records retain their original counts.
Deviations: links navigation additionally accepts a schema-checked source offset
for embedded footnote definitions. Media/graphics remain lazy and pass-owned.
Known issues: pagePreview and Phase 4 steps 6–10 remain, followed by Phases 5–8.
Live resource/index invalidation remains Phase 5. Owner manual acceptance is not
run; no phase-completion claim.

### Phase 4 progress — Page Preview, 2026-10-07

Delivered: source-compatible modifier-hover and Alt+Enter previews, keyboard
focus/escape behavior, read-only task previews, attachment rendering, late-reply
generation checks and lifecycle cleanup. Internal previews preserve the originating
note and distinguish Markdown links from wikilinks when opened.
Checks: `pnpm check` (187 unit tests passed), `pnpm test:browser` (14/14).
Native not rerun: no native wiring change since embeds' 1/1 check. Logs:
`docs/checks/phase4-pagepreview-{check,browser}.txt`.
Ledger: 86/15/2/333/12. Manual preview scenarios added, not run.
Deviations: popup is attached to its editor DOM so plugin-owned theme and link
handlers apply; it still uses fixed viewport positioning.
Known issues: Phase 4 steps 6–10 remain: full structured properties, split table
controller/cell projection, inlineTitle rename/view transfer, tags/suggest/search,
pasteHtml/copyForAgent/markers. Then Phase 5 index/host features, Phase 6 command/
settings/parity inventory, Phase 7 public API and Phase 8 packaging/handover remain.
No phase-completion claim; owner manual acceptance is not run.

### Phase 4 (incomplete) — Feature plugins continuation, 2026-10-07

Delivered in this run: links, codeBlocks, math, diagrams, callouts, footnotes,
tasks, embeds and pagePreview, each committed with unit coverage, README and
manual scenarios. Added direct, disposable editor-DOM link listeners so widgets
cannot bypass link handling via CodeMirror's ignoreEvent filter. Added definition
back-reference controls for repeated footnotes. Kernel toggle checks now verify
render pre/post-processors and fence claims as well as compartments and commands.
Seven retained smoke ledger rows are correctly rewritten rather than retired.

Final checks, in order: `pnpm check` (187 unit tests passed; lint, all TypeScript
projects and contribution generation passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, latest packaged extension in its isolated /tmp profile).
Logs: `docs/checks/phase4-continuation-{check,browser,native}.txt`.
Ledger: 86/15/2/333/12 (ported/rewritten/changed/retired/todo), total 448.

Deviations from DESIGN.md: typed render/preProcess and render/changed hooks
support cross-block footnotes and feature refresh; links accepts a validated
source offset for embedded footnote navigation. The existing browser smoke build
uses the production Prism plugin and loads split modules over its fixture server.
Script/data/command/file application schemes are refused rather than confirmed.
All recommended section 25 defaults remain adopted; verify keys remain unbound.

Known issues / exact remaining work:

- Phase 4: structured properties (draft reconciliation, scalar/list/chip editing,
  row sorting/dragging, structured clipboard, type preferences keyed by vault,
  heading focus and save-time draft commit); tables (split controller, cell edit
  projection, selection, navigation, menus, drag/scroll, clipboard and Vim cell
  transfer); inlineTitle (rename, focus intent and independent panel view transfer);
  tags/suggest/search (channels, sources, worker/cancellation); pasteHtml,
  copyForAgent and markers. Each still needs its full lifecycle unit coverage,
  README, contributions and manual scenarios.
- Phase 5: replace the per-panel snapshot vault with shared per-vault indexes,
  nearest-marker roots, worker parsing, persistence, open-document overlays,
  exclusions and incremental link resolution; migrate resource/suggestion/tag/
  search consumers; unresolved styling; outline/symbols, backlinks/unlinked
  mentions, outgoing links, tags view, linkUpdates, quickSwitcher and wordCount;
  the 10,000-note measurement and its record.
- Phase 6: finish command/setting routing and defaults, plugin management and
  workspace editor association command; comprehensive manual inventory and
  PARITY.md with unobserved rows. Keep verify bindings unbound.
- Phase 7: frozen public API/declarations, isolated external plugin contexts,
  selection snapshots and errors, marker mapping, external actions/processors,
  complete facade unit tests and API.md.
- Phase 8: final packaging/notices and allowlist audit, README/CAPABILITIES/
  CHANGELOG, sample external plugin, complete manual handover, zero todo ledger
  rows and ordered release checks. Native smoke packaging during this run does
  not establish Phase 8 completion.
- Manual acceptance has not run. Fresh resource/index invalidation is still
  absent. The latest completed feature is pagePreview; the next implementation
  unit is structured properties. Its pinned source was inspected but not ported.

This is an incomplete checkpoint, not a phase-completion record. No external
permission/tool/resource blocker was found; this run did not finish the requested
through-Phase-8 scope. No push, publication, owner-profile installation or source
repository modification occurred.

### Phase 4 progress — Properties sheet, 2026-10-08

Delivered: structured scalar/list/chip editing, focused draft reconciliation,
row selection and structured clipboard, sorting/drag ordering, type preferences,
heading paging and Add File Property. Split sheet/form controls under 400 lines.
Added strict pre-flush draft participants to the document service; invalid drafts
reject save. Host preferences and webview registrations dispose with the plugin.
Checks: `pnpm check` (193 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, packaged isolated /tmp profile). Logs:
`docs/checks/phase4-properties-{check,browser,native}.txt`.
Ledger: 87/15/2/333/11 (ported/rewritten/changed/retired/todo).
Deviations: property controls use a plugin-local sheet adapter over injected
services; strict document flush participants propagate draft errors rather than
using error-isolating events. Type preferences use the vault service root, whose
nested-marker discovery remains Phase 5. Heading-to-title focus is a typed event
for the upcoming inlineTitle plugin.
Known issues: tables, inlineTitle, tags/suggest/search, pasteHtml/copyForAgent/
markers remain in Phase 4, followed by Phases 5–8 as itemized in the preceding
incomplete record. Nested-root preference isolation and title-focus integration
are pending those owning units. Owner manual acceptance has not run.

### Phase 4 progress — Tables, 2026-10-08

Delivered: split table controller, projected cell editing, rectangular selection,
clipboard, boundary navigation, row/column menus, sorting, handles and edge scroll;
15 table operations and insertion contributed to the palette. Formatting and Vim
cell transfer use injected services. Selection capture maps cell ranges into the
outer document. Fixed source-disclosure mapping on prefix insertion, stale widget
reuse after plugin restart, and cancelled rendering overwriting cell editors.
Also corrected property-type broadcasts between independently owned panel contexts
using disposable shared-store subscriptions and tested strict draft flush errors.
Checks: `pnpm check` (199 unit tests passed), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, packaged isolated profile). Logs:
`docs/checks/phase4-tables-{check,browser,native}.txt`.
Ledger: 87/15/2/333/11. Source table browser/native scenarios remain retired;
manual table scenarios added, including the drag/scroll regression.
Deviations: controller operations are split by responsibility into functions with
an explicitly typed controller receiver; all modules remain below 400 lines.
The editor exposes typed active-view/projected-selection hooks; document input
markers and grouping, basic inline presentation, formatting and Vim transfer use
public plugin contracts. Render requests accept cancellation before DOM writes.
Known issues: inlineTitle, tags/suggest/search, pasteHtml/copyForAgent/markers,
then Phases 5–8 remain. Nested vault discovery and the full host index remain
Phase 5. Cell HTML-paste conversion awaits pasteHtml. Owner manual acceptance,
including table drag and nested cell presentation, has not run.

### Phase 4 (composition fixes) — 2026-10-08

Delivered (kernel unit): caller-bound service reads through the exported
`bindCaller` symbol, cached per consumer context and provider identity; injected
rank ordering for event listeners, with prepend as a slot and stable per-owner
registration order. Included the owner's uncommitted DESIGN.md changes.
Violation fixed: event listener priority previously depended on activation
history; ordering now uses rank and owner ID, including after update/restart.
Checks: `pnpm check` (201 unit tests passed). Smoke suites deferred until the
last composition commit, as requested. Log: `docs/checks/composition-kernel.txt`.
Ledger: 87/15/2/333/11 (ported/rewritten/changed/retired/todo).
Deviations from DESIGN.md: tied ranks sort by owner ID, allowing all external
plugins to share the rank after built-ins while remaining deterministic.
Known issues: composition still needs bootstrap catalog ranks, ordered editor
registry and caller forwarding, editor settings, view-state contributions,
folding ownership/reconfiguration/cache fix, controller updates, catalog-wide
composition tests and plugin audit/manual scenarios. Then Phase 4 inlineTitle,
tags/suggest/search, pasteHtml/copyForAgent/markers and Phases 5–8 remain.

Composition registry unit, 2026-10-08: replaced append-only compartments with
one sorted registry; caller-bound editor and Live Preview registrations preserve
consumer ownership. Host, panel and webview roots receive the same catalog rank.
Line numbers precede folding; tables precede Vim in the override slot. Included
the owner's additional first-ranked renderer rule: block selection now takes the
first match, with generic core renderers explicitly in the base fallback slot.
Violations fixed: activation-history extension priority, delegated renderers
losing their owner, and reversed renderer precedence. Registry tests preserve
unrelated state-field identity; the feature fixture uses the real registry and
asserts ordered owners after every feature toggle and a seeded toggle sequence.
Checks: `pnpm check` (204/204); smoke suites still deferred to final composition
commit. Log: `docs/checks/composition-registry.txt`. Ledger unchanged.
Known issues: editor settings, feature-owned view state, folding reconfigure/cache,
controller update, remaining composition audit and config-change tests still
come first; remaining Phase 4 plugins and Phases 5–8 are unchanged above.

Composition state unit, 2026-10-08: reviewed and retained the interrupted working
changes. Editor owns validated `editor.useTabs`/`editor.tabSize`, propagated by
host RPC and applied through `fiber.update`/`reconfigure` without replacing the
view. The feature controller updates existing fibers. Generic schema-validated
view-state contributions retain unknown/inactive keys and restore late arrivals.
Folding now owns its field, commands, ranges and persistence; its private
configuration compartment preserves folds. Heading queries use the immutable
Text metadata cache instead of allocating a string-keyed parse for each query.
Callouts own disclosure memory, remap renamed/nested source identities and update
live disclosures on restore. Moved the existing view-transfer tests without
removing their assertions and added state, settings and cache regressions.
Violations fixed: editor-wide indentation was implicit rather than configured;
core owned feature state; settings recreated feature fibers; core-setting RPC
bypassed fiber update; folding reparsed metadata and lost state on reconfiguration;
callout restore did not update live disclosures.
Checks: `pnpm check` (211/211; lint, typecheck and generated contributions passed).
Log: `docs/checks/composition-state.txt`. Smoke suites deferred to the final
composition commit. Ledger unchanged: 87/15/2/333/11, total 448.
Deviation: legacy top-level `folded`/`folds` wire fields remain validated read-only
compatibility inputs; new captures store data in generic contributions.
Known issues: finish catalog-wide behavioral composition checks, audit every
plugin and document manual scenarios; then the previously listed remaining
Phase 4 plugins and Phases 5–8. Manual acceptance remains unrun.

**Composition fixes complete — 2026-10-08.** This closes every composition item
in the preceding Known issues; it does not mark Phase 4 complete. The preserved
work was reviewed before extension and committed in the state unit above. The
final unit audits all 27 implemented plugins and adds owner manual scenarios.
Full per-plugin evidence and scope: [composition audit](docs/COMPOSITION_AUDIT.md).

Violations found and fixes (including the earlier composition commits):

- Activation-history event priority → prepend slots plus shared catalog ranks,
  stable owner/per-owner order and caller-bound service reads.
- Append-order editor compartments → one sorted extension registry; stable
  line-number/folding gutters and table-before-Vim overrides.
- Delegated renderer ownership lost → caller forwarding through Live Preview.
- Last matching renderer won → first-ranked match and explicit core fallback slot.
- Missing core indentation settings → validated editor.useTabs/editor.tabSize,
  resource-scoped host propagation and in-place editor reconfiguration.
- Core owned feature view state → generic validated contributions; folding owns
  ranges/field and callouts owns disclosures, with late restore and unknown keys.
- Settings disposed/recreated fibers → fiber.update; editor, folding and autoPair
  use compartments, properties retains its editing service while replacing its
  renderer, links retains its listeners and initial-navigation lifetime.
- Folding lost ranges/reparsed metadata → preserve fold state while reconfiguring
  the service; query cached metadata using immutable Text identity.
- Fold gutter stayed stale after config/tab-width changes → explicit foldingChanged
  predicate, preserving current ranges while refreshing available markers.
- Callout restore left mounted disclosures stale and missed nested rename identity
  → owned live bindings and local/nested prefix remapping.
- Catalog tests checked owners alone → compare keymaps, renderer order/winners,
  content attributes, pair data and fold behavior with fresh starts; exercise
  every feature, config changes and seeded toggles; assert state retention and
  guard all production feature modules against editor singleton settings.

Final checks, in required order: `pnpm check` **215/215 unit tests**, lint, all
TypeScript projects and contribution generation passed; `pnpm test:browser`
**14/14**; `pnpm test:vscode` **1/1**, freshly packaged in its isolated `/tmp`
profile. Logs: `docs/checks/composition-audit-{check,browser,native}.txt`.
No smoke assertions were removed or suites expanded. Ledger remains **87 ported,
15 rewritten, 2 changed, 333 retired, 11 todo; total 448**. The pinned inventory
contains 446 source scenarios plus two additional ledger rows. Manual scenarios
are documented, **not run**; smoke success is not owner acceptance.

Deviations: equal catalog ranks use owner ID as a deterministic tie break;
legacy top-level folded/folds protocol data remains a validated compatibility
input while new captures use generic contributions. Existing Vim Ex callbacks
are deactivated on disposal because the dependency lacks a removeEx API; this
pre-existing limitation is recorded in the audit. No other design deviation.

Known issues / remaining work (outside this run):

- Phase 4: inlineTitle (rename, focus intent and independent panel view transfer),
  tags, suggest, search (sources/channels/worker/cancellation), pasteHtml,
  copyForAgent and markers, with their lifecycle coverage, contributions, README
  and manual scenarios. HTML paste into table cells and rename UI acceptance
  await their owning units. None was started in this run.
- Phase 5: shared live per-vault indexing, nearest-marker roots, workers,
  persistence/overlays/exclusions/incremental resolution, consumer migration,
  host views/link updates/quick switcher/word count and 10,000-note measurement.
- Phase 6: command/settings parity, plugin management, editor association,
  manual inventory and PARITY.md; verify bindings remain unbound.
- Phase 7: frozen API/declarations, external contexts, selection/error facade,
  markers/actions/processors, facade tests and API.md.
- Phase 8: packaging/notices/allowlist, release documentation, sample external
  plugin, complete handover, zero todo ledger rows and ordered release checks.
- Owner manual acceptance remains unrun, including split-panel recovery,
  gutter/widget appearance, property drafts and table/Vim focus. The current
  vault remains the Phase 3 snapshot stub; nested-root preference isolation
  and fresh index/resource invalidation remain later-phase work.

Stop after the composition audit commit, with a clean tree for the owner's
code-quality tooling. No push, publication, owner-profile installation or change
to human-learning, its worktrees or vscode-embedPDF occurred.

### Readability pass progress — Tables, 2026-10-08

Delivered: committed the owner's tooling baseline unchanged (`21ac0e6`), then
replaced the tables controller's imported `this:` fields with collaborators:
`grid.ts` owns rendering/source snapshots, `projection.ts` owns the cell editor,
`selection.ts` owns grid selection, `keyboard.ts` routes boundary movement,
`clipboard.ts` owns clipboard/formatting, and `toolbar.ts` owns menus. The
controller wires callbacks and reconciles snapshots. Rewrote the long cell editor,
handle/selection gesture registrations and menu construction; table `apply` now
lists named registrations and render-pass lifetime lives in `content.ts`.
Rewrote the tables README and added the manual regression section.

Backlog before → after (file counts per rule): max-lines-per-function 66 → 58;
complexity 33 → 29; max-params 13 → 12; no-nested-ternary 19 → 18; max-depth
1 → 1; no-restricted-syntax 6 → 0. Distinct backlog files: 86 → 73. All 13
table files formerly listed are removed; no rule limit or exemption was added.
Added five pure-logic unit tests; count 215 → 220. No behavior bug was found
or intentionally fixed in this rewrite. Native wiring is unchanged.

Checks: `pnpm check` 220/220, formatting/lint/typecheck/contributions passed;
`pnpm test:browser` 14/14. Native smoke not rerun for this unit: no native
wiring change. Logs: `docs/checks/readability-tables-{check,browser}.txt`.
Baseline was independently checked: 215/215 unit, 14/14 browser smoke.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo,
total 448. Manual scenarios documented, not run.
Deviations: none; no new inline lint disables.

Known issues / exact remaining work:

- Readability first: properties controls/chips/lists and the rest of its backlog;
  pagePreview/controller; host/workbench, editor and footnotes registrations;
  markdown/search/evaluate and metadata/footnote-extract; all remaining entries
  in eslint.legacy.mjs. Rewrite remaining plugin READMEs, add kernel generation/
  Context-proxy why-comments, extend manual regression inventory per rewritten
  plugin, then delete the empty backlog/config block and run ordered completion
  checks with the dated completion record. This table unit is not completion
  of the readability pass.
- Then Phase 4 inlineTitle, tags, suggest, search, pasteHtml, copyForAgent and
  markers, each with lifecycle/composition units, contributions, README and
  manual scenarios. Phases 5–8 remain as specified above: live shared vault
  index and host features, command/settings parity, public API, packaging/docs
  and complete handover. No new feature or phase completion is claimed here.
- Owner acceptance remains unrun; prioritize the table drag/scroll, cell
  projection and two-panel/Vim scenarios in the manual regression section.

### Readability pass progress — Property chips and lists, 2026-10-08

Delivered: chip draft commit/cancel/focus recovery is owned by `chip-draft.ts`;
chip focus/menu/clipboard registrations stay in `chips.ts` with an options object
and narrow `chip-actions.ts` contract. List reconciliation, latest-value writes
and pending-entry removal live in `lists.ts`; input events and scalar normalization
are separate responsibilities in `list-input.ts` and `list-values.ts`.
`chip-values.ts` retains duplicate-occurrence matching. Rewrote the Properties
README to the prescribed template; its earlier nested-vault status remains in
Phase 4/Phase 5 records. Added owner regression scenarios; not run.

Backlog since preceding unit → now: max-lines-per-function 58 → 56; complexity
29 → 28; max-params 12 → 11; no-nested-ternary 18 → 17; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 73 → 71. Removed chips/lists entries;
no added exemptions, inline disables, weakened tests or intentional behavior
changes. Added two scalar/occurrence units: count 220 → 222.
Checks: `pnpm check` 222/222, formatting/lint/types/contributions passed;
`pnpm test:browser` 14/14. Native not run: no native wiring changes.
Logs: `docs/checks/readability-property-lists-{check,browser}.txt`.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo.
Deviations: none. No newly discovered behavior bug.

Known issues / exact remaining work: readability remains incomplete. Next are
properties controls, then editing/fields/form/order/selection/sheet-html/sheet/
webview; pagePreview/controller; host/workbench, editor and footnotes apply;
markdown/search/evaluate and metadata/footnote-extract; every other entry still
listed in eslint.legacy.mjs. Finish remaining READMEs, kernel why-comments and
manual regression inventory, remove the exhausted backlog and run completion
smokes. Then deliver remaining Phase 4 plugins and Phases 5–8 as specified in
the preceding record. No new plugin or phase was completed by this unit.

### Readability pass progress — Property controls, 2026-10-08

Delivered: replaced the monolithic structural-control binder with named panel,
row and order registrations. `control-edits.ts` owns commit guards/focus recovery;
`row-name.ts` owns rename validation/type retention; `row-menu.ts` owns type and
selection menus; `row-navigation.ts` maps keys to row actions. Retained panel/
row bindings and existing selection/order lifetimes preserve reconciliation.
Added pure units for post-removal focus and key priority; README/manual inventory
updated. No intentional behavior changes or newly discovered bug.

Backlog since preceding unit → now: max-lines-per-function 56 → 55; complexity
28 → 27; max-params 11 → 11; no-nested-ternary 17 → 16; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 71 → 70. No new lint disables or
exceptions. Unit count 222 → 224.
Checks: `pnpm check` 224/224 and `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-property-controls-{check,browser}.txt`.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo.
Deviations: none. Manual acceptance has not run.

Known issues / exact remaining work: properties editing/fields/form/order/
selection/sheet-html/sheet/webview; then pagePreview/controller, host/workbench,
editor and footnotes registration functions, markdown/search/evaluate and
metadata/footnote-extract, and all other remaining eslint.legacy.mjs entries.
Complete remaining README rewrites, kernel why-comments and manual regression
inventory before the readability completion record and ordered checks. Remaining
Phase 4 plugins and Phases 5–8 are unchanged from the Tables progress record.

### Readability pass progress — Property scalar editing, 2026-10-08

Delivered: scalar drafts have a `PropertyField` owner with named begin/commit/
cancel/event operations; checkbox registration remains in `fields.ts`.
`PropertyEditing` takes named options instead of nine positional parameters.
Extracted pure edit/order composition to `edit-transaction.ts` and separated
conversion confirmation from its stale-source check and application. Added tests
for rename/removal ordering, explicit order, no-op/stale edits and conversion
value policy. Existing unit assertions were preserved. README/manual updated.

Backlog since preceding unit → now: max-lines-per-function 55 → 53; complexity
27 → 26; max-params 11 → 10; no-nested-ternary 16 → 16; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 70 → 68. No exemptions or inline
disables added. Unit count 224 → 227.
Checks: `pnpm check` 227/227; `pnpm test:browser` 14/14. Native not run because
native wiring is unchanged. Logs: `docs/checks/readability-property-editing-{check,browser}.txt`.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo.
Deviations: none. No intentional behavior changes or new bug fixes.

Known issues / exact remaining work: properties form/order/selection/sheet-html/
sheet/webview; then pagePreview/controller, host/workbench, editor and footnotes
registrations, markdown/search/evaluate and metadata/footnote-extract, and all
other remaining eslint.legacy.mjs entries. Finish remaining READMEs, kernel
why-comments, manual regression inventory and readability completion checks.
Remaining Phase 4 plugins and Phases 5–8 remain as previously recorded. Owner
manual acceptance has not run; no phase completion is claimed.

### Readability pass progress — Properties complete, 2026-10-08

Delivered: finished the Properties backlog. Form heading navigation and creation
are separate operations; selection has named pointer/clipboard/keyboard handlers;
ordering separates gesture creation, movement, drop and cancellation. Sheet
reconciliation separates row reuse from deferred focus restoration. HTML rendering
has named row, scalar, list, checkbox and nested-value renderers. `apply` lists
registrations, with renderer reconfiguration owned by `PropertyPresentation`.
README lists every file and actual injected services/events; manual regression
inventory now covers all rewritten property interactions.

Backlog since preceding unit → now: max-lines-per-function 53 → 47; complexity
26 → 22; max-params 10 → 9; no-nested-ternary 16 → 14; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct backlog files 68 → 62. All Properties files
are removed; no new exceptions/inline disables. Three rendering units raise the
count 227 → 230. No intentional behavior changes or separately discovered bugs.
Checks: `pnpm check` 230/230 and `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-properties-final-{check,browser}.txt`.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo.
Deviations: none. Owner manual acceptance remains unrun.

Known issues / exact remaining work: pagePreview/controller; host/workbench,
editor and footnotes registrations; markdown/search/evaluate and metadata/
footnote-extract; every other remaining eslint.legacy.mjs entry. Complete all
remaining plugin README rewrites and kernel why-comments; extend the manual
regression inventory and finish ordered readability checks/record. Then finish
Phase 4 inlineTitle/tags/suggest/search/pasteHtml/copyForAgent/markers and Phases
5–8 exactly as specified above. Only the Tables and Properties portions of the
readability backlog are complete; this is not overall readability completion.

### Readability pass progress — Page Preview, 2026-10-08

Delivered: page-preview controller now separates hover, keyboard and focus
registrations from popup loading; DOM/placement lives in `popup.ts` and note/
attachment rendering in `content.ts`. Generation ownership and read-only task
contexts are retained. Popup state is installed before keyboard focus moves,
preserving focus-event ordering. Plugin apply lists theme/controller registrations.
README rewritten; owner regression scenarios added. No intentional behavior change.

Backlog since preceding unit → now: max-lines-per-function 47 → 46; complexity
22 → 21; max-params 9 → 9; no-nested-ternary 14 → 14; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 62 → 61. No inline disables or new
exemptions. Added note-context and label units: 230 → 232.
Checks: `pnpm check` 232/232 and `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-preview-{check,browser}.txt`.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo.
Deviations: none. No newly discovered behavior bug; manual checks remain unrun.

Known issues / exact remaining work: host/workbench, editor and footnotes
registrations; markdown/search/evaluate and metadata/footnote-extract; all other
remaining eslint.legacy.mjs entries. Finish all remaining plugin READMEs,
kernel generation/Context-proxy comments and manual regression inventory, then
remove the backlog and run ordered completion checks. Remaining Phase 4 plugins
and Phases 5–8 are unchanged from the Tables record; no phase is complete here.

### Readability pass progress — Native workbench adapter, 2026-10-08

Delivered: workbench assembly now composes document, command, configuration and
file adapters. `NativeDocuments` owns stable native/wrapper identity and live
getters. Panel creation, transport, active-tab checks and state subscriptions
are named functions; all remain in the native adapter module rather than spreading
VS Code imports through feature plugins. No behavioral or policy change.

Backlog since preceding unit → now: max-lines-per-function 46 → 45; complexity
21 → 21; max-params 9 → 9; no-nested-ternary 14 → 14; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 61 → 60. No exceptions added.
Checks in order: `pnpm check` 232/232; `pnpm test:browser` 14/14;
`pnpm test:vscode` 1/1, freshly packaged in `/tmp/markdown-workbench-e2e-7235d867`.
Logs: `docs/checks/readability-workbench-{check,browser,native}.txt`.
No smoke suite expansion. Ledger unchanged: 87/15/2/333/11, total 448.
Deviations: none. No new pure algorithm or bug fix; unit count unchanged.

Known issues / exact remaining work: editor and footnotes registrations;
markdown/search/evaluate and metadata/footnote-extract; all other remaining
eslint.legacy.mjs entries. Complete other plugin READMEs, kernel why-comments
and manual regression inventory, then remove the backlog and run completion
checks. Remaining Phase 4 plugins and Phases 5–8 remain undelivered as recorded
above. Native smoke success does not imply owner acceptance or Phase 8 completion.

### Readability pass progress — Editor, 2026-10-08

Delivered: host registration separates active contexts and the editor facade;
panel setup takes named lifecycle options and has dedicated channel registrations.
Webview apply lists view/settings/service/selection/persistence/reveal setup.
`service.ts` owns caller-bound registration; `persistence.ts` owns capture/restore
and persistence subscriptions. Scroll anchoring has an instance owner with named
capture/restore/measurement methods. Rewrote the README and manual regression
inventory. Extension owner tie-breaking is named and unit-covered.

Backlog since preceding unit → now: max-lines-per-function 45 → 41; complexity
21 → 21; max-params 9 → 8; no-nested-ternary 14 → 13; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 60 → 55. All Editor entries removed;
no new exemptions or inline disables. Unit count 232 → 233.
Checks, in order: `pnpm check` 233/233; `pnpm test:browser` 14/14;
`pnpm test:vscode` 1/1, fresh VSIX in the isolated /tmp profile.
Logs: `docs/checks/readability-editor-{check,browser,native}.txt`.
Ledger unchanged: 87/15/2/333/11, total 448. No smoke additions.
Deviations: none. No intentional behavior changes or newly discovered source bug.

Known issues / exact remaining work: footnotes registrations; markdown/search/
evaluate and metadata/footnote-extract; every other remaining eslint.legacy.mjs
entry. Rewrite remaining plugin READMEs and add kernel why-comments; finish manual
regression inventory, remove the empty backlog/config block, and run readability
completion checks. Then remaining Phase 4 plugins and Phases 5–8 as recorded
above. Full owner acceptance remains unrun; no phase completion is claimed.

### Readability pass progress — Footnotes plugin, 2026-10-08

Delivered: apply lists definition invalidation, theme, inline/block renderers,
pass processors and insertion registration. `preprocess.ts` resolves placeholders
as pure logic; `RenderedReferences` owns render-pass controls and cleanup;
`ReferenceControl` owns preview DOM, listeners and late-render disposal. Reference
mounting takes named capabilities rather than five positional parameters. README
and manual regression inventory updated. Existing behavior is preserved.

Backlog since preceding unit → now: max-lines-per-function 41 → 39; complexity
21 → 21; max-params 8 → 7; no-nested-ternary 13 → 13; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 55 → 53. No new lint exceptions.
Added two preprocessing units; count 233 → 235.
Checks: `pnpm check` 235/235; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change since Editor's 1/1. Logs:
`docs/checks/readability-footnotes-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11, total 448. Deviations: none. No new bug fix.

Known issues / exact remaining work: markdown/search/evaluate and metadata/
footnote-extract next; every other remaining eslint.legacy.mjs entry, remaining
plugin READMEs, kernel why-comments and manual regression coverage; then remove
the empty backlog and run readability completion checks. The rest of Phase 4
and Phases 5–8 remain as above. Owner manual scenarios remain unrun.

### Readability pass progress — Search evaluation, 2026-10-08

Delivered: compiled queries share a `SearchComparison` regex cache; each evaluated
document owns lazy content, tag, property and structural-region caches. Named
methods separate Boolean, property, tag and scoped evaluation. Scalar/null/numeric
comparison and document-kind inference no longer use nested ternaries. Existing
source search assertions remain intact; three units cover typed comparisons,
recursive arrays, regex sensitivity cache isolation and file-kind inference.

Backlog since preceding unit → now: max-lines-per-function 39 → 38; complexity
21 → 20; max-params 7 → 7; no-nested-ternary 13 → 12; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 53 → 52. No new exceptions. Unit
count 235 → 238. Checks: `pnpm check` 238/238; `pnpm test:browser` 14/14.
Native not rerun: pure evaluation rewrite, no native wiring change. Logs:
`docs/checks/readability-search-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none; no behavior bug fixed.
The search plugin is still undelivered; this is its existing pure foundation only.

Known issues / exact remaining work: metadata/footnote-extract, then all other
remaining eslint.legacy.mjs entries; remaining plugin READMEs, kernel comments
and manual regression inventory. Remove the exhausted backlog and run ordered
readability completion checks before remaining Phase 4 and Phases 5–8. Those
phase deliverables are unchanged from the Tables record. Owner acceptance unrun.

### Readability pass progress — Footnote metadata, 2026-10-08

Delivered: extraction now reads definitions, collects reference candidates and
assigns reading-order numbers as separate stages. `footnote-definitions.ts`
owns syntax exclusion and continuation/source segments; `footnote-candidates.ts`
owns tree collection and quote/list-prefix normalization. Candidate collection
receives only definition ranges. Added segment-boundary and unmappable-candidate/
duplicate-definition units; all original footnote assertions remain intact.

Backlog since preceding unit → now: max-lines-per-function 38 → 37; complexity
20 → 19; max-params 7 → 7; no-nested-ternary 12 → 12; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 52 → 51. No added lint exceptions.
Unit count 238 → 240. Checks: `pnpm check` 240/240; `pnpm test:browser` 14/14.
Native not rerun: pure extraction rewrite, no native wiring change. Logs:
`docs/checks/readability-footnote-metadata-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none. No behavior bug fixed.
Manual Footnotes regression scenarios above cover consumers; not run by the agent.

Known issues / exact remaining work: the 51 files still listed in
eslint.legacy.mjs, including the kernel proxy/event/schema backlog, remaining
pure Markdown modules, shared utilities and plugin registrations. Finish all
remaining plugin READMEs and kernel why-comments, manual inventory and ordered
completion checks; delete the empty backlog/config block only once all entries
comply. Remaining Phase 4 plugins and Phases 5–8 remain unchanged and incomplete.

### Readability pass progress — Kernel, 2026-10-08

Delivered: Context proxy delegates declared-service reads and caller binding to
named logic; comments explain the actual consumer receiver, provider-identity
cache and Promise `then` probe. Fiber comments explain generation invalidation
before awaited cleanup. Event registration uses named owner/logger/slot options;
owner tie-breaking and schema bound keywords/measurements are explicit helpers.
Clarified the kernel README's API-boundary responsibility without claiming Phase 7.

Backlog since preceding unit → now: max-lines-per-function 37 → 37; complexity
19 → 18; max-params 7 → 6; no-nested-ternary 12 → 10; max-depth 1 → 1;
no-restricted-syntax 0 → 0. Distinct files 51 → 48. Kernel stays at 878 formatted
production lines, under the unchanged 1,000-line budget. No inline disables added.
Two schema/event units raise count 240 → 242; existing lifecycle/race assertions
remain intact. Checks: `pnpm check` 242/242; `pnpm test:browser` 14/14.
Native not rerun: no native adapter change since Editor's 1/1. Logs:
`docs/checks/readability-kernel-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none. No behavior bug fixed.

Known issues / exact remaining work: the 48 files still in eslint.legacy.mjs;
remaining plugin README rewrites and manual regression inventory; delete the
backlog/config block only after all remaining files comply, then run ordered
readability completion checks and write its final before/after record. The
requested kernel why-comments are now done. Remaining Phase 4 plugins and
Phases 5–8 remain undelivered as specified above; owner manual acceptance unrun.

### Readability pass progress — Markdown HTML rules, 2026-10-08

Delivered: named inline/block math rules, callout transformation/closing-token/
metadata helpers, early-return block-ID attachment, and a typed raw-HTML guard.
The Markdown-It renderer callback tuple is forwarded without exceeding the
parameter limit. Added alias/fold and math/block-ID units; existing render
security, nested-callout and Markdown assertions remain unchanged.

Backlog since preceding unit → now: max-lines-per-function 37 → 35; complexity
18 → 17; max-params 6 → 5; no-nested-ternary 10 → 10; max-depth 1 → 0;
no-restricted-syntax 0 → 0. Distinct files 48 → 44. No new lint exceptions.
Unit count 242 → 244. Checks: `pnpm check` 244/244; `pnpm test:browser` 14/14.
Native not rerun: pure rendering rules, no native wiring change. Logs:
`docs/checks/readability-html-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none; no behavior fixes.
Existing Live Preview, Math and Callouts manual scenarios cover these rules;
owner acceptance remains unrun.

Known issues / exact remaining work: the 44 files remaining in eslint.legacy.mjs,
remaining plugin README rewrites and manual regression inventory; then remove
the empty backlog/config block and run readability completion checks. Remaining
Phase 4 plugins and Phases 5–8 are unchanged and still incomplete.

### Readability pass progress — Commands, 2026-10-08

Delivered: named per-panel action binding, host palette and feature-command
reconciliation/invocation guards. Webview command map is a pure registry; apply
lists service, host-action, RPC and key registrations. Action ordering remains
flush → focus guard → native action inside the session queue. README rewritten
and command regression scenarios added; old README progress text is superseded
by existing Phase 3 completion records. No new feature behavior.

Backlog since preceding unit → now: max-lines-per-function 35 → 32; complexity
17 → 17; max-params 5 → 5; no-nested-ternary 10 → 10; max-depth 0 → 0;
no-restricted-syntax 0 → 0. Distinct files 44 → 41. No exceptions added.
Registry unit raises count 244 → 245. Checks in order: `pnpm check` 245/245;
`pnpm test:browser` 14/14; `pnpm test:vscode` 1/1, fresh isolated-profile VSIX.
Logs: `docs/checks/readability-commands-{check,browser,native}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none; no intentional bug fixes.

Known issues / exact remaining work: remaining 41 backlog files, other plugin
READMEs and manual regressions; remove empty backlog/config block and run
readability completion checks. Remaining Phase 4 plugins and Phases 5–8 are
still undelivered as recorded above. Owner manual acceptance remains unrun.

### Readability pass progress — Document, 2026-10-08

Delivered: `ViewConnection` owns attachment, buffered updates, synchronization
and strict draft flushes; webview apply lists service/update/flush registrations.
Input grouping separates boundary checks from ordinary typing continuity. Native
edit iteration uses the library's typed callback tuple. README and manual
regression inventory updated. Added two transaction-based grouping units without
expanding the browser/native suites; original draft-flush assertions remain.

Backlog since preceding unit → now: max-lines-per-function 32 → 31; complexity
17 → 16; max-params 5 → 4; no-nested-ternary 10 → 10; max-depth 0 → 0;
no-restricted-syntax 0 → 0. Distinct files 41 → 38. No new lint exceptions.
Unit count 245 → 247. Checks in order: `pnpm check` 247/247;
`pnpm test:browser` 14/14; `pnpm test:vscode` 1/1, freshly packaged isolated /tmp
profile. Logs: `docs/checks/readability-document-{check,browser,native}.txt`.
Ledger independently recounted: 87 ported, 15 rewritten, 2 changed, 333 retired,
11 todo; 448 total. Deviations: none. No behavior bug fixed.

Known issues / exact remaining work, readability first:

- Backlog: host/navigation; markdown/metadata/index; markdown/properties
  edits/merge/order/scalar-edits; markdown/search canvas/query; markdown/tables/model;
  plugins/callouts/webview; codeBlocks code-highlight/code-selection/code-source/
  webview; diagrams/webview; embeds image-dialog/image/post-process/webm/webview;
  formatting inline/lines/webview; links host/webview; livePreview inline/
  rendered-position/webview; math commands/webview; render/webview; resources/host;
  tasks/webview; vim/webview; shared/fuzzy; shared/rpc/endpoint; webview/features;
  webview/ui/menu. These are the exact 38 remaining files in eslint.legacy.mjs.
- README template pass still needed for autoPair, callouts, codeBlocks, diagrams,
  dialect, embeds, folding, formatting, indentGuides, lineNumbers, links,
  livePreview, math, render, resources, smartLists, spellcheck, tasks, vault, vim.
  Extend manual regressions for each rewritten plugin. Kernel why-comments are
  done. After all entries comply, delete backlog/config block and write the dated
  readability completion record with ordered completion checks.
- Phase 4: inlineTitle rename/focus/view transfer; tags; suggest sources/channels;
  search worker/cancellation; pasteHtml including table cells; copyForAgent;
  markers. Each needs contributions, lifecycle/composition units, README and manual
  scenarios. No new Phase 4 plugin was delivered in this run.
- Phase 5: shared live per-vault index, nearest-marker roots, workers, persistence,
  unsaved overlays, exclusions, incremental resolution, consumer migration,
  unresolved styling, outline/symbols, backlinks/unlinked mentions, outgoing links,
  tags view, rename link updates, quick switcher, word count and 10,000-note measure.
- Phase 6: complete commands/settings routing, plugin management, workspace editor
  association, manual inventory and PARITY.md. Keep verify bindings unbound.
- Phase 7: frozen facade/declarations, isolated external contexts, selection/error
  handling, marker mapping, external actions/processors, full facade tests/API.md.
- Phase 8: packaging/notices/allowlist audit, release docs, sample external plugin,
  complete handover, zero todo ledger rows and ordered final release checks.
- Owner acceptance remains unrun. Prioritize table drag/scroll and cell projection,
  Properties drafts/IME/row operations, then two-panel state/undo and plugin toggles.

Cumulative readability counts so far: 86 → 38 distinct files;
66 → 31 long-function, 33 → 16 complexity, 13 → 4 parameter,
19 → 10 nested-ternary, 1 → 0 depth, 6 → 0 receiver-pattern files;
215 → 247 unit tests. The readability pass and all requested later phases remain
incomplete. No external tool, permission or resource blocker has been identified.
No push, publication, owner-profile installation or source-repository changes.

### Readability pass progress — Fuzzy matching, 2026-10-08

Delivered: separated grapheme normalization, non-overlapping whole-token matching,
ordered subsequence fallback, contiguous ranges and source-coordinate mapping.
The scoring formula and original UTF-16 highlights are preserved. Added two units
covering reordered tokens, fallback ordering, occupied matches and normalization.
Backlog: 38 → 37 distinct files; long-function 31 → 30; complexity 16 → 15;
other rule counts unchanged. No new exemptions, inline disables or behavior fixes.
Checks: `pnpm check` 249/249. Smoke suites not rerun for this pure helper rewrite;
no webview or native wiring changed. Log: `docs/checks/readability-fuzzy-check.txt`.
Ledger unchanged: 87 ported / 15 rewritten / 2 changed / 333 retired / 11 todo.
Deviations: none. Owner acceptance remains unrun.

Known issues: finish the remaining 37 eslint.legacy.mjs files, remaining README
and manual regression inventory, then ordered readability completion checks.
Phase 4 inlineTitle, tags, suggest, search, pasteHtml, copyForAgent and markers
remain. Phase 5 belongs exclusively to Claude on claude/phase5-vault; do not
change its branch, worktree or VaultIndex interface. Phase 6 must wait for the
Phase 5 completion record on main. Phase 6 command/settings/parity, Phase 7 API
and Phase 8 packaging/documentation deliverables remain as listed above.

### Readability pass progress — YAML ordering and scalars, 2026-10-08

Delivered: property ordering separates entry/source-token discovery, flow/block
reordering and value-preservation verification. Scalar serialization names its
quote-style policy. Added two units for CRLF flow maps, unsupported numeric keys,
negative zero and multiline strings. Existing alias/comment/quoting tests remain.
Backlog: 37 → 35 distinct files; long-function 30 → 29; complexity 15 → 13;
other counts unchanged. No new exemptions, inline disables or behavior fixes.
Checks: `pnpm check` 251/251, including formatting/lint/types/contributions.
Log: `docs/checks/readability-property-order-check.txt`. Smoke suites not rerun:
only pure YAML helpers changed. Ledger: 87/15/2/333/11, unchanged.
Deviations: none. Existing Properties manual regressions cover sorting and scalar
editing; owner acceptance remains unrun.

Known issues: the remaining 35 backlog files, README/manual inventory and ordered
readability completion checks; then Phase 4 inlineTitle, tags, suggest, search,
pasteHtml, copyForAgent and markers. Claude owns Phase 5; its completion record
must be on main before Phase 6. Phases 6–8 remain as specified in the plan.

### Readability pass progress — Structural YAML edits, 2026-10-08

Delivered: structural editing now validates the request, finds or creates the
header, delegates add/rename/remove/set to a YAML map editor, then verifies the
candidate. Each map operation owns its source changes; untouched YAML remains
byte-preserved. Added a unit for absent/duplicate keys, atomic removal rejection
and no-op rename/removal. Existing tests and assertions are unchanged.
Backlog: 35 → 34 distinct files; long-function 29 → 28; complexity 13 → 12;
other counts unchanged. No new exceptions or intentional behavior change.
Checks: `pnpm check` 252/252; log `docs/checks/readability-property-edits-check.txt`.
Smoke suites not rerun: pure YAML logic only. Ledger unchanged: 87/15/2/333/11.
Deviations: none. Existing Properties manual regressions cover these operations.
Known issues: remaining 34 backlog files and README/manual inventory before
readability completion; Phase 4's seven remaining plugins; Claude's Phase 5
handoff gate; Phases 6–8 as specified above. Owner acceptance remains unrun.

### Readability pass progress — Math, 2026-10-08

Delivered: apply lists cleanup, renderer, typesetting and command registrations;
node typesetting receives only its node, pass, cleanup set and logger. Preserved
registration/disposal ordering and late-result cancellation. Named delimiter
placement and added a unit for line-start/mid-line/empty-document insertion.
README follows the template; manual regression inventory includes pending loads.
Backlog: 34 → 32 distinct files; long-function 28 → 27; nested-ternary 10 → 9;
other counts unchanged. No new exceptions, inline disables or behavior fixes.
Checks in order: `pnpm check` 253/253; `pnpm test:browser` 14/14. Native not
rerun: no native wiring change. Logs: `docs/checks/readability-math-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none. Manual acceptance unrun.
Known issues: remaining 32 backlog files, remaining README/manual inventory and
ordered readability completion checks; Phase 4 inlineTitle/tags/suggest/search/
pasteHtml/copyForAgent/markers; Claude's Phase 5 handoff gate; Phases 6–8 as planned.

### Readability pass progress — Diagrams, 2026-10-08

Delivered: apply names block and fence registrations; DiagramRenderer owns the
serial Mermaid queue, render identities, per-pass cancellation and restoration.
The lazy-load/security/sanitization behavior and cleanup ordering are unchanged.
README follows the template; manual regressions include queued loads and errors.
Backlog: 32 → 31 distinct files; long-function 27 → 26; other counts unchanged.
No new exemptions, inline disables, pure algorithm or intentional behavior fix.
Checks in order: `pnpm check` 253/253; `pnpm test:browser` 14/14. Native not
rerun: no native wiring change. Logs: `docs/checks/readability-diagrams-{check,browser}.txt`.
Ledger unchanged: 87/15/2/333/11. Deviations: none. Manual acceptance unrun.
Known issues: remaining 31 backlog files, README/manual inventory and readability
completion checks; Phase 4's seven remaining plugins; Claude's Phase 5 handoff;
Phases 6–8 as specified above. No phase completion is claimed.

### Phase 5 (incomplete) — Vault index and host features, part 1 (Claude), 2026-10-08

Delivered: the vault index (DESIGN §12) replaces the Phase 3 stub behind the
unchanged `VaultIndex` interface, extended with `file(path)` and a
`VaultChange` argument for change listeners. One index per vault is shared by
panels and views (`vaults` service), with root discovery from
`vault.rootMarkers`, a warm start from a persisted snapshot, reconciliation by
time and size, parsing in `dist/workers/vault.cjs` one note at a time, file and
folder events, unsaved text of open notes, Obsidian's `getLinkpathDest` order,
incremental re-resolution, excluded files and a 50,000-file limit. Host
features: Backlinks (linked and unlinked mentions, status bar count), Outgoing
Links, Markdown Outline (beside this editor, following the caret), Quick Switcher,
Word Count and Link Updates (prompt/always/never, folder renames). The VS Code
side is `src/host/vault-system.ts` and `src/host/views.ts`;
`scripts/measure-vault.ts` (`pnpm measure:vault`) measures the budgets.
Checks: `pnpm check` (330 passed after rebasing on main), `pnpm test:browser` (14/14),
`pnpm test:vscode` (1/1, isolated profile).
Measurements (10,000 generated notes, 35 MB, worker parsing, Apple Silicon,
with Codex building on the same machine): cold index 5.1–5.7 s with the longest
host block 19–23 ms; warm start until links resolve about 1.0 s with the longest
block about 17 ms (one outlier of 74 ms under load); reconciliation after a warm
start about 90 ms, longest block 2 ms. Snapshot 55 MB in 129 files.
Ledger: 87/16/2/333/10 (ported/rewritten/changed/retired/todo); the nested-vault
property scope test is rewritten as a root-discovery test.
Deviations from DESIGN.md:

- Excluded files follow Obsidian: indexed and resolvable, flagged `excluded`
  and left out of the switcher, suggestions, search and unlinked mentions
  (DESIGN §12.2 updated).
- `vault/changed` and `vault/resolved` carry the vault root (DESIGN §7.3 updated).
- No `DocumentSymbolProvider`: VS Code's Markdown support already provides one,
  and a second would list headings twice. Markdown Outline shows only beside this
  editor.
- Window-level plugins (views, switcher, word count, link updates) are listed in
  `workbenchFeatures` in the catalog, switched by `workbench-features.ts`, and
  are not part of the editor composition tests, which have no editor half to
  compose.
- The snapshot is sharded and packs positions (DESIGN §12.2 says one JSON file).
  Known issues:
- Tags view and unresolved-link styling in `links` wait for Phase 4's `tags`
  and `links` changes; `suggest`, `tags` and `search` must use the vault index
  (not scans) when they land. Claude does these after rebasing on Phase 4.
- The host block is at or slightly above the 16 ms budget on 10,000 notes; the
  remaining cost is replacing the file list and resolving one batch of links.
- Plugin-local `*.test.ts` files under `src/plugins` are not in any tsconfig
  project, so they are run but not type-checked; Phase 5 tests live under
  `test/unit` for that reason.
- Manual acceptance (docs/MANUAL_TEST_PLAN.md, Phase 5 section) not run.

### Readability pass progress — Callouts, 2026-10-08

Delivered: named theme, block renderer, disclosure post-processing and insertion
registrations. Disclosure DOM handlers receive only the details element, lifetime
signal and remember callback; saved per-panel memory and registration order remain
unchanged. README and manual regression inventory follow the required template.
Backlog: 31 → 30 distinct files; long-function 26 → 25; other counts unchanged.
No new exemptions, inline disables, pure algorithm or intentional behavior fix.
Checks: `pnpm check` 331/331; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-callouts-{check,browser}.txt`.
Ledger: 87/16/2/333/10 after Claude’s Phase 5 part-one merge. Deviations: none. Manual acceptance unrun.
Known issues: remaining 30 backlog files, README/manual inventory and readability
completion checks; remaining Phase 4 plugins, Claude's Phase 5 handoff gate and
Phases 6–8 as listed above.

### Readability pass progress — Tasks, 2026-10-08

Delivered: inline renderer and checklist commands have named registrations;
rendered control binding lives in post-process.ts with explicit local versus
embedded edit routing. It receives only render, editing, RPC and logging
capabilities. Expected-line checks and disabled-preview/disposal behavior remain.
README rewritten; manual regression inventory includes stale lines and toggles.
Backlog: 30 → 29 distinct files; long-function 25 → 24; other counts unchanged.
No new exceptions, inline disables, pure algorithm or intentional behavior fixes.
Checks: `pnpm check` 331/331; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-tasks-{check,browser}.txt`.
Ledger: 87/16/2/333/10 after Claude’s Phase 5 part-one merge. Deviations: none. Owner acceptance unrun.
Known issues: remaining 29 backlog files and README/manual inventory, followed by
readability completion checks; Phase 4's remaining seven plugins, Claude's Phase 5
handoff gate and Phases 6–8 as specified above.

### Readability pass progress — Formatting, 2026-10-08

Delivered: named command assembly, command/key registrations, caret-based unwrap,
word wrapping and selected-text toggling. Line-prefix selection has an explicit
branch. Added two units for caret/word/empty selection and independent multiple
ranges. README/manual regressions updated; existing source assertions retained.
Backlog: 29 → 26 distinct files; long-function 24 → 22; nested-ternary 9 → 8;
other counts unchanged. No exceptions or intentional behavior fixes.
Checks: `pnpm check` 333/333; `pnpm test:browser` 14/14. Native not rerun:
formatting changed no native wiring. Logs: `docs/checks/readability-formatting-{check,browser}.txt`.
Ledger: 87/16/2/333/10 after Claude's Phase 5 part-one merge. Corrected preceding
Callouts/Tasks records to their actual 331-test logs; the merge added 78 tests.
Deviations: none. Manual acceptance remains unrun.
Known issues: remaining 26 backlog files and README/manual inventory, then ordered
readability completion checks; remaining Phase 4 plugins. Phase 5 part one is on
main but not complete; Claude owns its remaining consumer migration, Tags view
and unresolved styling. Do not start Phase 6 without its completion record.
Phases 6–8 remain as specified above.

### Readability pass progress — Table alignment, 2026-10-08

Delivered: replaced nested alignment ternaries with explicit center/left/right
branches, preserving divider parsing and all table behavior. No logic extraction
or new tests; existing alignment/round-trip units remain intact.
Backlog: 26 → 25 distinct files; nested-ternary 8 → 7; other counts unchanged.
Checks: `pnpm check` 333/333; log `docs/checks/readability-table-model-check.txt`.
Smoke suites not rerun for this pure branch rewrite. No new lint exceptions.
Ledger: 87/16/2/333/10. Deviations: none. Manual acceptance unrun.
Known issues: remaining 25 backlog files and README/manual inventory before
readability completion; Phase 4's remaining plugins; Claude's incomplete Phase 5
handoff; Phases 6–8 remain as specified above.

### Readability pass progress — RPC dispatch, 2026-10-08

Delivered: endpoint dispatch separates response settlement, notification delivery,
request execution and result validation; outbound validation delegates request
lifetime setup. Cancellation/error primitives live in lifecycle.ts, re-exported
through the unchanged endpoint API. Added cancellation-listener and duplicate-ID
units; validation, timeout, handler-disable and late-result assertions remain.
Backlog: 25 → 24 distinct files; long-function 22 → 21; complexity 12 → 11;
other counts unchanged. No new exceptions or intentional behavior fixes.
Checks: `pnpm check` 335/335; `pnpm test:browser` 14/14. Native not rerun:
no native adapter wiring change. Logs: `docs/checks/readability-rpc-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: remaining 24 backlog files and README/manual inventory; ordered
readability completion checks; Phase 4's seven plugins; Claude's incomplete
Phase 5 handoff and Phases 6–8 as specified above.

### Readability pass progress — Feature reconciliation, 2026-10-08

Delivered: a controller owns the serialized settings queue and active fibers;
per-feature enable/disable/update is separate from catalogue traversal. Parsing,
configuration signatures, update rather than recreation, disposal guards and
render invalidation remain unchanged. No pure algorithm added.
Backlog: 24 → 23 distinct files; complexity 11 → 10; other counts unchanged.
Checks: `pnpm check` 335/335; `pnpm test:browser` 14/14. Native not rerun:
webview reconciliation only. Logs: `docs/checks/readability-features-{check,browser}.txt`.
Ledger: 87/16/2/333/10. No new lint exceptions or behavior fixes. Deviations: none.
Known issues: remaining 23 backlog files, README/manual inventory and ordered
readability completion checks, then the remaining Phase 4 plugins. Claude's
Phase 5 is incomplete; Phases 6–8 remain gated. Owner composition/manual scenarios
are documented but unrun.

### Readability pass progress — Metadata collection, 2026-10-08

Delivered: metadata entry point owns caching and assembly; collect.ts owns
reference definitions and syntax collection with separate wiki/Markdown/list
operations; block-extract.ts owns block-ID targeting and opaque-syntax exclusion.
Footnote bodies retain offset mapping into original source. Added two units for
footnote links/tags/list parents, standalone/opaque block IDs and alias forms.
Backlog: 23 → 22 distinct files; long-function 21 → 20; complexity 10 → 9;
nested-ternary 7 → 6; other counts unchanged. No new exceptions or behavior fixes.
Checks: `pnpm check` 337/337; log `docs/checks/readability-metadata-check.txt`.
Smoke suites not rerun: pure metadata only. Ledger: 87/16/2/333/10.
Deviations: none. Existing Footnotes/Properties/core manual scenarios cover
consumers; owner acceptance remains unrun.
Known issues: remaining 22 backlog files, README/manual inventory and ordered
readability completion checks; Phase 4 remaining plugins, Claude's incomplete
Phase 5 handoff, then Phases 6–8 as specified above.

### Readability pass progress — Code Blocks, 2026-10-08

Delivered: selected-fence discovery/caching is separate from lazy highlighter
loading and viewport traversal; render-pass controls, copy and source reveal have
named operations. Source-offset mapping takes named coordinates; Prism aliases
use explicit branching. Added a fence-boundary selection unit without changing
existing offset assertions. README/manual inventory updated.
Backlog: 22 → 18 distinct files; long-function 20 → 18; complexity 9 → 8;
parameters 4 → 3; nested-ternary 6 → 5. No new exceptions or behavior fixes.
Checks: `pnpm check` 338/338; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-codeblocks-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: remaining 18 backlog files, README/manual inventory and ordered
readability completion checks; remaining Phase 4 plugins; Claude's incomplete
Phase 5 handoff and Phases 6–8 as specified above.

### Readability pass progress — Vim, 2026-10-08

Delivered: apply names service, host-shortcut consumer, native action hooks, Ex
commands and editor-extension registrations. Hook restoration, inert stopped Ex
callbacks and table-cell mode transfer remain unchanged. README removes stale
migration status and documents actual service/limits; manual inventory updated.
Backlog: 18 → 17 distinct files; long-function 18 → 17; other counts unchanged.
Checks: `pnpm check` 338/338; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-vim-{check,browser}.txt`.
Ledger: 87/16/2/333/10. No new exceptions, pure algorithms or behavior fixes.
Deviations: none; existing removeEx limitation remains. Owner acceptance unrun.
Known issues: remaining 17 backlog files, README/manual inventory and readability
completion checks, remaining Phase 4 plugins, Claude's incomplete Phase 5 handoff
and Phases 6–8 as specified above.

### Readability pass progress — Render pipeline, 2026-10-08

Delivered: render pass lifetime, remote-content restrictions and fence dispatch
are separate responsibilities; apply owns cleanup and service assembly. Preserved
preprocess/sanitize/fence/postprocess/measure order, trust rules and abort checks.
Added a unit for reverse cleanup, reentrant disposal and late registrations.
README/manual inventory updated, removing stale Phase 3 progress prose.
Backlog: 17 → 16 distinct files; long-function 17 → 16; complexity 8 → 7;
other counts unchanged. No new lint exceptions or intentional behavior fixes.
Checks: `pnpm check` 339/339; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-render-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: remaining 16 backlog files, README/manual inventory and readability
completion checks; remaining Phase 4 plugins, Claude's incomplete Phase 5 handoff
and Phases 6–8 as specified above.

### Readability pass progress — Resources, 2026-10-08

Delivered: NoteResources owns each panel's known sources, authorization, contained
stat/read operations and resource classification. Host apply registers the service
and RPC. Kept the VaultIndex interface unchanged, realpath/virtual-symlink checks,
unsaved native text and mtime URLs. Added a kind-precedence/fallback unit; README
and manual regressions updated without the obsolete snapshot-resolver claim.
Backlog: 16 → 15 distinct files; long-function 16 → 15; nested-ternary 5 → 4;
other counts unchanged. No new exceptions or intentional behavior fixes.
Checks in order: `pnpm check` 340/340; `pnpm test:browser` 14/14;
`pnpm test:vscode` 1/1, freshly packaged in the isolated /tmp profile.
Logs: `docs/checks/readability-resources-{check,browser,native}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: remaining 15 backlog files and README/manual inventory before
readability completion checks, remaining Phase 4 plugins, Claude's incomplete
Phase 5 handoff and Phases 6–8 as specified above.

### Readability pass progress — Query grammar, 2026-10-08

Delivered: SearchParser owns its cursor and named expression/unary/group/property/
quoted/regex/unquoted rules. File-search detection uses explicit union branches.
Added two units for recursive file scope detection, property literals/negative
numbers and exact parse-error positions. Original search assertions are intact.
Backlog: 15 → 14 distinct files; long-function 15 → 14; complexity 7 → 6;
nested-ternary 4 → 3; other counts unchanged. No exceptions or behavior fixes.
Checks: `pnpm check` 342/342; log `docs/checks/readability-query-check.txt`.
Smoke suites not rerun: pure parser rewrite. Ledger: 87/16/2/333/10.
Deviations: none. Search feature delivery remains Phase 4, not this rewrite.
Known issues: remaining 14 backlog files and README/manual inventory, ordered
readability completion checks, remaining Phase 4 plugins, Claude's incomplete
Phase 5 handoff and Phases 6–8 as specified above. Owner acceptance unrun.

### Readability pass progress — YAML merge, 2026-10-08

Delivered: merge request validation, value combination, YAML edit accumulation
and final-value verification are separate operations. MergeEdits owns only the
source/header/parsed document and accumulated edits. Added a regression for
existing null-versus-falsy replacement behavior and appended values; original
structured clipboard/cycle/alias assertions remain unchanged.
Backlog: 14 → 13 distinct files; long-function 14 → 13; complexity 6 → 5;
other counts unchanged. No new exceptions or intentional behavior fixes.
Checks: `pnpm check` 343/343; log `docs/checks/readability-property-merge-check.txt`.
Smoke suites not rerun: pure YAML rewrite. Ledger: 87/16/2/333/10.
Deviations: none. Existing Properties clipboard manual scenarios cover consumers.
Known issues: remaining 13 backlog files and README/manual inventory before
readability completion checks, remaining Phase 4 plugins, Claude's incomplete
Phase 5 handoff and Phases 6–8 as specified above. Owner acceptance unrun.

### Readability pass progress — Editor menus, 2026-10-08

Delivered: MenuSession owns panel stacks, focus, submenu and dismissal lifetimes;
button construction, command invocation and viewport placement are named units.
The internal opener takes an options object; the injected Menu API is unchanged.
Added a pure key-navigation unit including wraparound and empty menus. Test lives
under test/unit because webview production tsconfig intentionally excludes Node.
Backlog: 13 → 12 distinct files; long-function 13 → 12; parameters 3 → 2;
other counts unchanged. No new lint exceptions or intentional behavior fixes.
Checks: `pnpm check` 344/344; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-menu-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Manual regression inventory updated;
owner acceptance unrun.
Known issues: remaining 12 backlog files and README/manual inventory, ordered
readability completion checks, remaining Phase 4 plugins, Claude's incomplete
Phase 5 handoff and Phases 6–8 as specified above.

### Readability pass progress — Links, 2026-10-08

Delivered: named initial-navigation, opener, wikilink renderer, click-handler and
command registrations. Host routing separates authorization/claims, external
scheme policy and internal resolution. Existing click-selection and initial-reply
lifetimes are preserved. README/manual inventory updated; no Phase 5 styling work.
Backlog: 12 → 10 distinct files; long-function 12 → 10; complexity 5 → 4;
other counts unchanged. No new exemptions, pure algorithms or behavior fixes.
Checks in order: `pnpm check` 344/344; `pnpm test:browser` 14/14;
`pnpm test:vscode` 1/1, freshly packaged in its isolated /tmp profile.
Logs: `docs/checks/readability-links-{check,browser,native}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: host/navigation, markdown/search/canvas, embeds image-dialog/image/
post-process/webm/webview, livePreview inline/rendered-position/webview remain in
the backlog. Finish remaining README/manual inventory and readability completion
checks, then Phase 4 inlineTitle/tags/suggest/search/pasteHtml/copyForAgent/markers.
Claude owns remaining Phase 5 consumers/styling; its completion record must precede
Phase 6. Phases 6–8 remain as specified above.

### Readability pass progress — Native navigation, 2026-10-08

Delivered: separate local-realpath and virtual-symlink containment, resolution,
note creation and native opening operations. The existing five-argument Navigation
contract is adapted with its typed parameter tuple to named internal options;
callers (including Claude's vault registry) and VaultIndex remain unchanged.
No pure algorithm added, no behavior fixes, exemptions or inline disables.
Backlog: 10 → 9 distinct files; long-function 10 → 9; complexity 4 → 3;
parameters 2 → 1; other counts unchanged.
Checks in order: `pnpm check` 344/344; `pnpm test:browser` 14/14;
`pnpm test:vscode` 1/1, freshly packaged isolated /tmp profile. Logs:
`docs/checks/readability-navigation-{check,browser,native}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Manual inventory updated; acceptance unrun.
Known issues: markdown/search/canvas; embeds image-dialog/image/post-process/webm/
webview; livePreview inline/rendered-position/webview; remaining README/manual
inventory and readability completion checks. Then remaining Phase 4 plugins,
Claude's Phase 5 completion gate, and Phases 6–8 as specified above.

### Readability pass progress — Canvas search data, 2026-10-08

Delivered: canvas-data.ts validates node/edge identity and optional fields;
canvas geometry names side selection, coordinate offsets and self-loop routing.
Public exports and validation errors remain unchanged. Added three units for
invalid payloads/edges, coordinate mapping, facing curves and full self loops.
Backlog: 9 → 8 distinct files; long-function 9 → 8; complexity 3 → 2;
nested-ternary 3 → 2; other counts unchanged. No new exceptions or behavior fixes.
Checks: `pnpm check` 347/347; log `docs/checks/readability-canvas-data-check.txt`.
Smoke suites not rerun: pure data/geometry only. Ledger: 87/16/2/333/10.
Deviations: none; this preserves existing search foundation, not a Canvas feature.
Known issues: embeds image-dialog/image/post-process/webm/webview and livePreview
inline/rendered-position/webview; remaining README/manual inventory and readability
completion checks. Then remaining Phase 4 plugins, Claude's Phase 5 completion
gate and Phases 6–8 as specified above. Owner acceptance unrun.

### Readability pass progress — Live Preview, 2026-10-08

Delivered: an inline decoration builder owns ranges/line deduplication and named
bullet/block/link/syntax operations; custom renderers retain detached callable
context methods. Source projection separates syntax removal from offset mapping.
Apply names engine, invalidation, fallback and mode registrations. README corrects
stale renderer-priority prose; manual regressions include drag/IME and toggles.
Added three units for basic/custom decorations and Unicode/empty projections.
Backlog: 8 → 5 distinct files; long-function 8 → 5; complexity 2 → 1;
nested-ternary 2 → 1; parameters unchanged at 1. No new exceptions or behavior fixes.
Checks: `pnpm check` 350/350; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-livepreview-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: Embeds image-dialog/image/post-process/webm/webview are the five
remaining backlog files. Finish remaining README/manual inventory and ordered
readability completion checks, then Phase 4 inlineTitle/tags/suggest/search/
pasteHtml/copyForAgent/markers. Claude's Phase 5 completion gate and Phases 6–8
remain as specified above.

### Readability pass progress — Image inspection, 2026-10-08

Delivered: ImageControls owns zoom state, toolbar, keyboard/wheel, pan and resize
registrations; ImageInspector owns dialog lifetime, saved scale and focus return.
Controls take named options rather than seven parameters. Added saved-scale
validation/legacy actual-size unit; manual zoom/pan/loading regressions added.
Backlog: 5 → 3 distinct files; long-function 5 → 3; parameters 1 → 0;
nested-ternary 1 → 0; complexity unchanged at 1. No new exceptions or behavior fixes.
Checks: `pnpm check` 351/351; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-images-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: Embeds post-process/webm/webview, remaining README/manual inventory
and readability completion checks. Then remaining Phase 4 plugins, Claude's
Phase 5 completion gate and Phases 6–8 as specified above.

### Readability pass progress — WebM recovery, 2026-10-08

Delivered: binary metadata/cluster processing in webm-stream.ts, browser recovery
in media-recovery.ts, and MediaSource buffer/event handling in media-source.ts;
webm.ts preserves the public exports. Unknown-size boundary detection, timestamp
ordering, cancellation and Opus-preroll behavior remain unchanged. Added a unit
for truncated and invalid unknown-size elements; source fixture tests retained.
Backlog audit found stale compact-array entries for navigation/image parameters,
image ternaries and WebM complexity that earlier line-based removal missed.
Removed them and reran check: only post-process.ts and webview.ts long-function
entries remain (2 distinct files; all other rule lists empty). Earlier progress
counts described rewritten files; this record corrects actual exemption removal.
No new exemptions, inline disables or intentional behavior fixes.
Checks: `pnpm check` 352/352; `pnpm test:browser` 14/14. Native not rerun:
no native wiring change. Logs: `docs/checks/readability-webm-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Manual inventory updated; acceptance unrun.
Known issues: Embeds post-process/webview, remaining README/manual inventory and
readability completion checks; remaining Phase 4 plugins, Claude's Phase 5 gate
and Phases 6–8 as specified above.

### Readability pass progress — Embeds lifecycle, 2026-10-08

Delivered: EmbedPass owns placeholder restoration, resource resolution, per-kind
image/media/note rendering and nested-pass disposal. It receives only its render,
resource and opening capabilities; plugin apply names renderer/content/command
registrations. README lists actual files/services/limits and manual regressions.
Backlog exhausted: 2 → 0 distinct files, long-function 2 → 0; all other lists
already empty. Deleted eslint.legacy.mjs and its config block. No rule limits
changed, no new inline disables or intentional behavior fixes.
Checks: `pnpm check` 352/352; `pnpm test:browser` 14/14. Native not rerun for
this webview-only unit; completion check follows. Logs:
`docs/checks/readability-embeds-{check,browser}.txt`.
Ledger: 87/16/2/333/10. Deviations: none. Owner acceptance unrun.
Known issues: finish the remaining README template audit (autoPair, dialect,
folding, indentGuides, lineNumbers, smartLists, spellcheck), manual inventory and
ordered readability completion checks/record. Then remaining Phase 4 plugins,
Claude's Phase 5 completion gate and Phases 6–8 as specified above.

### Readability pass progress — Remaining plugin READMEs, 2026-10-08

Delivered: rewrote autoPair, dialect, folding, indentGuides, lineNumbers,
smartLists and spellcheck READMEs from the live implementations. Each now names
user behavior, flow, files, services/events/settings and limits. Removed stale
Phase 3 status and generic claims of commands where none exist. Reviewed the
other built-in READMEs, including Claude's new Phase 5 documentation; his files
remain untouched. Added the remaining manual regression inventory.
Checks: `pnpm check` 352/352; log `docs/checks/readability-readmes-check.txt`.
Smoke suites deferred to the immediate readability completion checks; docs only.
Ledger: 87/16/2/333/10. No new code, exceptions or behavior changes.
Known issues: run the ordered readability completion checks and write the final
before/after record, then continue remaining Phase 4 plugins. Claude's Phase 5
completion gate and Phases 6–8 remain as specified above. Manual acceptance unrun.

### Readability pass — 2026-10-08

**Completed against the plan's automated acceptance criteria.** Owner hands-on
acceptance remains Phase 9 and is not claimed.

Delivered: exhausted the original 86-file backlog with responsibility-based
rewrites, preserving behavior; removed eslint.legacy.mjs and its config block.
All current source is checked under the unchanged limits. Plugin READMEs follow
the required behavior/flow/files/contracts/limits structure, stale project-status
prose is removed, kernel lifetime/proxy invariants are explained, and the manual
plan includes regressions for rewritten plugins. Earlier progress records cover
Tables, Properties, Page Preview, native Workbench, Editor, Footnotes, kernel,
HTML rendering, Commands and Document.

This run completed the 38 files outstanding at its start:

- host/navigation; markdown/metadata/index; markdown/properties edits, merge,
  order, scalar-edits; markdown/search canvas, query; markdown/tables/model;
- plugins/callouts/webview; codeBlocks code-highlight, code-selection, code-source,
  webview; diagrams/webview; embeds image-dialog, image, post-process, webm, webview;
- formatting inline, lines, webview; links host, webview; livePreview inline,
  rendered-position, webview; math commands, webview; render/webview;
  resources/host; tasks/webview; vim/webview;
- shared/fuzzy; shared/rpc/endpoint; webview/features; webview/ui/menu.
  New collaborators are named and documented in the unit records/READMEs. The
  original baseline list remains auditable in commit 21ac0e6; all 86 paths are
  covered by this record and the preceding readability records.

Backlog before → after: 86 → 0 distinct files; max-lines-per-function 66 → 0;
complexity 33 → 0; max-params 13 → 0; nested-ternary 19 → 0; depth 1 → 0;
receiver-pattern 6 → 0. During this run 38 → 0 distinct files. A final audit
removed stale compact-array exemptions missed by line-based edits, as recorded
in WebM. No added inline eslint-disable directives; no raised limits or added
legacy files. No behavioral bugs were intentionally fixed in this pass.

Unit tests before → after: 215 → 352 overall. Readability added 59 units across
runs (32 before this run, 27 here); Claude's concurrent Phase 5 part-one merge
added 78. Existing assertions and the smoke suites were not weakened or expanded.
Final checks, in order: `pnpm check` **352/352**, formatting/lint/all TypeScript
projects/contributions passed; `pnpm test:browser` **14/14**;
`pnpm test:vscode` **1/1**, freshly packaged VSIX in the isolated /tmp profile.
Logs: `docs/checks/readability-complete-{check,browser,native}.txt`.
Ledger: **87 ported / 16 rewritten / 2 changed / 333 retired / 10 todo**, 448 total.
The ledger change came from Claude's Phase 5 root-discovery unit. No source
scenario was dropped or newly retired in this readability run.

Deviations: none. Native navigation adapts its existing typed argument tuple to
named internal options to preserve the interface used by the concurrent vault
work. No push, publication, owner-profile installation or source-worktree edits.

Known issues / next work:

- Phase 4: inlineTitle rename/focus/per-panel view transfer; tags; suggest
  sources/channels; search query worker/cancellation; pasteHtml including cells;
  copyForAgent; markers. Each needs manifest, composition/lifecycle units, README,
  contributions, ledger and manual coverage. None was delivered by this pass.
- Phase 5 part one is on main, but no "Phase 5 (completed)" record exists.
  Claude owns remaining consumer integration, Tags view and unresolved styling.
  Keep VaultIndex unchanged and do not start Phase 6 until that gate is met.
- Phases 6–8: command/settings/parity, public API and packaging/handover as planned.
- Owner should first rerun table drag/scroll/cell projection and Properties drafts/
  IME, then two-panel undo/state, plugin toggles and embed/media cleanup.

### Phase 4 progress — Inline title, 2026-10-08

Delivered: default-on title widget in both presentation modes, controlled drafts,
IME/blur/Enter/Tab/Escape behavior, Properties/body focus via typed events and
validated rename/focus RPC. Native rename rechecks same-folder/local-file targets
and uses one WorkspaceEdit. The host flushes/captures all sibling panels, rejects
stale or cancelled requests, retains transfers by original panel ID and reopens
groups active-last. Initialized webviews restore independent selection, scroll,
mode and plugin contributions; handlers follow resource enablement and disposal.
Added composition coverage through the catalog and eight title/schema/rename/host
units; ported three remaining source protocol/transfer ledger cases.

Checks in order: `pnpm check` **361/361**, formatting/lint/types/contributions;
`pnpm test:browser` **14/14**; `pnpm test:vscode` **1/1**, freshly packaged isolated
/tmp profile. Logs: `docs/checks/phase4-inline-title-{check,browser,native}.txt`.
Smoke suites unchanged. Ledger: **87/19/2/333/7**, total 448.
README and manual scenarios added, including two-pane rename and IME; not run.

Deviations: the root host half owns resource-enabled handlers so transfers survive
panel recreation. A validated editor `initialized` notification emits typed
`editor/ready`; this avoids sending restores before feature registration. Property
focus is a bail event rather than cross-plugin DOM access. Source initialization's
focus intent is represented by explicit plugin focus/transfer schemas. No lint
exceptions, source-repository edits, publication or owner-profile installation.

Known issues: remaining Phase 4 tags, suggest, search, pasteHtml (including table
cells), copyForAgent and markers; each needs composition/lifecycle/unit/manual
coverage. Claude's Phase 5 is still incomplete and owns consumer integration,
Tags view and unresolved styling; do not start Phase 6 until its completion
record is on main. Phases 6–8 remain as planned. Native smoke proves boot/edit/
save/undo, not hands-on rename correctness; owner should test split-pane title
rename and Properties focus first for this plugin.

### Core fix — Panel vault service bridge, 2026-10-08

Found while wiring Phase 4 tag search: editor panels create isolated runtimes,
but the shared root `vaults` registry was never provided to them. Consequently
panel `vault` and its dependent host features stayed pending after the Phase 5
part-one merge. Editor now optionally injects the registry and provides that
same instance before panel feature configuration. RPC runtimes stay independent.
Added a unit proving two distinct panel kernels share the registry. Claude's
index implementation, worktree, branch and VaultIndex interface are unchanged.
This is a separately committed core wiring bug fix, not a readability rewrite
or a claim to complete any Phase 5 deliverable.
Checks in order: `pnpm check` 362/362; `pnpm test:browser` 14/14;
`pnpm test:vscode` 1/1, isolated fresh VSIX. Logs:
`docs/checks/panel-vault-bridge-{check,browser,native}.txt`.
Ledger unchanged: 87/19/2/333/7. No lint exceptions. Manual acceptance unrun.
Known issues: continue Phase 4 tags/suggest/search/pasteHtml/copyForAgent/markers;
Claude's Phase 5 completion gate still precedes Phases 6–8.

### Phase 4 progress — Tags, 2026-10-08

Delivered: inline tag widgets, rendered/shared-placeholder click handling and
validated tag search RPC. Host results use VaultIndex metadata (YAML, inline and
footnote tags), case-insensitive descendant matching, excluded-file filtering and
fuzzy quick-pick queries; opening uses the contained native navigation adapter.
Listeners/widgets/RPC dispose with the feature. Added indexed-search and host
lifecycle units, catalog composition coverage, README and manual scenarios.
The original tag RPC assertions now target the new schema.
Checks in order: `pnpm check` **365/365**; `pnpm test:browser` **14/14**;
`pnpm test:vscode` **1/1**, isolated fresh VSIX. Logs:
`docs/checks/phase4-tags-{check,browser,native}.txt`.
Ledger: **87/20/2/333/6**, total 448. No smoke expansion or lint exceptions.
Deviations: native quick pick instead of an in-editor results pane; indexed
metadata replaces the source's filesystem scan as designed. The hierarchical
Tags view remains Claude's Phase 5 work; its interface was not changed.
Known issues: Phase 4 suggest, search, pasteHtml (including cells), copyForAgent
and markers remain. Phase 5 completion must be on main before Phase 6; Phases 6–8
remain as planned. Owner tag/native interaction acceptance has not run.

### Phase 4 progress — Suggestions, 2026-10-08

Delivered: default-on completion framework, caller-owned trigger service/event,
Links and Tags sources, fuzzy-ranked indexed files/aliases/unresolved texts,
headings, explicit local/global blocks and case-merged tags. Requests/results are
bounded and validated, source switches are checked by the host, excluded files
are omitted, code/frontmatter is suppressed, bracket pairs are reused and
pending requests cancel on abort/disposal. Keys use the suggestion slot.
Six focused units cover triggers, insertion, literal-code suppression, indexed
candidates, schemas and host lifecycle; catalog composition now compares source
trigger outcomes across enablement histories. README/manual/ledger updated.

Checks in order: `pnpm check` **376/376**; browser smoke **14/14**; native smoke
**1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase4-suggest-{check,browser,native}.txt`. Existing suites unchanged.
Ledger remains **87/20/2/333/6**, total 448. No lint exceptions.
Deviations: built-in sources use the typed bail event directly to avoid optional
service dependency restarts; third-party sources can use caller-bound
`suggest.register`. Explicit block IDs only; arbitrary paragraphs do not acquire
new IDs on suggestion acceptance. No filesystem scan per request.
Known issues: Phase 4 search, pasteHtml (including table cells), copyForAgent and
markers remain. Claude's Phase 5 completion record must be on main before Phase 6;
Phases 6–8 remain as planned. Owner should test popup focus/IME, closing-bracket
reuse, alias/block navigation and toggles with table/Vim keys first. Manual
acceptance has not run.

### Phase 4 progress — Search query blocks, 2026-10-08

Delivered: query-specific block/fence renderers, accessible status/results and
refresh, cancellable subscriptions and index-triggered refresh. The host lists
VaultIndex files, excludes configured files and reads live unsaved text through
Vaults; no per-query workspace scan. Each query gets an isolated worker with
validated startup/submission/reply schemas, startup/evaluation deadlines and
termination on cancel or disable. Per-document errors are counted without losing
other results; fatal query/worker errors surface in the block. Source identity is
checked against the host-owned index and result paths are encoded relative links.

Ported four worker units and rewrote two client/protocol units; added indexed
eligibility/live-read and host disable/re-enable tests. Generic lifecycle and
composition tests include search and query-versus-code renderer precedence.
README/manual scenarios and all six remaining ledger rows updated.
Checks: `pnpm check` **385/385**, formatting/lint/types/contributions; browser smoke
**14/14**; native smoke **1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase4-search-{check,browser,native}.txt`. Smoke suites unchanged.
Ledger: **91 ported / 22 rewritten / 2 changed / 333 retired / 0 todo**, total 448.
Deviations: namespaced RPC cancellation replaces source ad-hoc search IDs; the
native adapter supplies only the packaged worker path. No lint exceptions or
new test dependency. Pathological regex testing is a bounded unit, not a fuzzer.
Known issues: Phase 4 pasteHtml (including cells), copyForAgent and markers remain;
Claude owns Phase 5, and its completion record on main still gates Phase 6.
Phases 6–8 remain. Manual query/embedded-link/refresh acceptance is unrun; owner
should test nested-folder result links, live unsaved edits, query errors and
source exposure while a query is loading first.

### Phase 5 (completed) — Vault index and host features (Claude), 2026-10-08

**Completed against the plan's automated acceptance criteria.** Part 1 (vault
index, Backlinks, Outgoing Links, Markdown Outline, Quick Switcher, Word Count,
Link Updates, `scripts/measure-vault.ts`) is recorded above. Owner hands-on
acceptance is not claimed.
Delivered in part 2:

- Unresolved-link styling in `links`: the panel host answers the webview's
  first request with the note's `unresolvedLinks`, then sends the set again
  after each re-resolution that changed it (`VaultIndex.onDidResolve`). Rendered
  wikilinks in the set get `is-unresolved` (dimmed, dotted underline).
- Tags view: the window half of `tags` (`src/plugins/tags/view.ts`), built with
  the ported tag tree from indexed metadata; case variants merge, counts are
  notes, excluded files are left out as in tag search. A click picks a note
  with the tag through the search the panel host uses (`pickTaggedNote`).
  Follows `plugins.tags.enabled` with the editor half; new settings
  `tags.viewSort` (name|frequency) and `tags.viewNested`.
- Consumers on the index: `resources` resolves through `vault.resolveLink`;
  `tags` search and `suggest` (Codex, Phase 4) read `VaultIndex` metadata,
  aliases and unresolved links; `search` (Codex, Phase 4) lists notes with
  `vault.files()` and reads text with `vaults.text()`.
  `test/unit/vault/no-scans.test.ts` fails if any source other than
  `src/host/vault-system.ts` lists folders. The stub was deleted in part 1.
- `test/unit/editor/bootstrap.test.ts` boots the real host wiring with an
  in-memory vault and fails if any window or panel plugin does not start. It
  fails on 852bf53, where part 1 left the panel `vault` service (and so
  `links`, `resources` and `properties`) pending until Codex's fix c7d29a1.
- Fuzzy scoring (`src/shared/fuzzy.ts`) is about 20 times faster with the same
  results: one `Intl.Segmenter`, no segmentation for printable-ASCII text, and
  the last query's tokens reused.
  Checks in order, after rebasing on Codex's search (d022d8b): `pnpm check`
  **390/390** (format, lint, all TypeScript
  projects, contributions); `pnpm test:browser` **14/14**; `pnpm test:vscode`
  **1/1**, freshly built, isolated /tmp profile. Logs:
  `docs/checks/phase5-complete-{check,browser,native}.txt`.
  Measurements, 10,000 generated notes on Apple Silicon. Indexing (part 1): cold
  5.1–5.7 s with the longest host block 19–23 ms; warm start about 1.0 s with a
  17 ms block. Per keystroke on the extension host, before → after the scorer
  change: Quick Switcher 292 → 24 ms; `[[` link suggest with a query
  389 → 28 ms, empty 46 → 41 ms; heading suggest across notes 194 → 61 ms;
  block suggest 234 → 92 ms; tag suggest 8 → 6 ms.
  Ledger: **91/22/2/333/0**, total 448, after Codex's search port. The ported
  tag-tree test now also covers the Tags view.
  Deviations from DESIGN.md:
- The links host follows `VaultIndex.onDidResolve`, not the `vault/resolved`
  event: panel kernels do not receive window events (DESIGN §13 links entry
  updated).
- The Tags view counts notes (the ported tag tree's tested behaviour), not tag
  occurrences.
- The tags webview half now has `reconfigure() { return true }`: the new
  settings only shape the window view, and the catalog test requires features
  to accept configuration changes in place.
  Known issues:
- Suggest rebuilds its candidates across all notes on each keystroke; heading
  and block suggestions across notes take 61–92 ms on 10,000 notes. Codex, as
  `suggest` owner: cache candidates per index change (`onDidChange`), compute
  `linkText` only for the shown 50, and run `pnpm exec tsx` on a generated
  vault like `scripts/measure-vault.ts` to confirm under 16 ms.
- The indexing host block is still slightly above the 16 ms budget on 10,000
  notes (part 1).
- When the catalog configuration test in `test/unit/features/lifecycle.test.ts`
  failed (once, while adding the tags settings), the file ran for about five
  minutes before failing instead of failing at once. Cause not investigated.
- Plugin-local `*.test.ts` files are not type-checked (part 1).
- Manual acceptance not run: Phase 5 section of docs/MANUAL_TEST_PLAN.md,
  including the new unresolved-link and Tags view scenarios.
  Phase 5 is complete: after Phase 4, Codex may start Phase 6.

### Phase 4 progress — HTML paste, 2026-10-08

Delivered: default-on HTML conversion with sanitizer, awaited typed
`paste/transform` pipeline and focused CodeMirror routing, including projected
table cells. Plain-text shortcuts, code and property inputs bypass conversion;
rectangular table paste keeps TSV behavior. Delayed transforms cannot overwrite
changed text/selections or closed views. Conversion preserves literal escaping,
formatting, tasks, tables, wiki aliases/embeds, TeX and callouts using the existing
Turndown dependency plus domain rules. Table clipboard now respects an already
handled event. Added five conversion/stale-paste/code-context units and catalog
lifecycle/composition coverage. README, manual plan and ledger notes updated.

Checks: `pnpm check` **396/396**, formatting/lint/types/contributions;
`pnpm test:browser` **14/14**. Logs:
`docs/checks/phase4-paste-html-{check,browser}.txt`. No native wiring changed;
native smoke not repeated for this unit. No smoke expansion or lint exceptions.
Ledger remains **91/22/2/333/0**, total 448.
Deviations: existing Turndown rules replace the source's handwritten generic DOM
walker; domain-specific conversions remain explicit. Rich paste does not download
attachments; menu paste and rectangular table ranges retain plain-text behavior.
Known issues: Phase 4 copyForAgent and markers remain. Claude's dated
"Phase 5 (completed)" record is now on main (c5b5a7a); after Phase 4, proceed to
Phases 6–8. Suggestion candidate caching/measurement remains in our ownership as
reported by Claude. Owner should test rich paste into an active cell, undo,
Shift+Mod+V and plugin toggles first; manual acceptance is unrun.

### Phase 4 progress — Copy for Agent, 2026-10-08

Delivered: command/palette, selection-only title action, editor/table selection
menus and Mod+Alt+C (including focused cells/grid). Root host service owns
resource-enabled validated handlers. Core `selections` captures flushed,
version-checked, host-held frozen snapshots, rejects invented text/foreign objects,
and maps wire positions to original CRLF offsets. Copy uses the LLM Wiki wording,
workspace-relative paths in one local root and full URIs otherwise. Dirty notes
offer Save and Copy / Copy Text Only / Cancel; saving recaptures selection, while
noninteractive service calls reject dirty documents. No chat handoff is performed.

Five focused units cover CRLF/column-zero lines, forged/stale snapshots, path
policy, dirty choices and handler disposal/re-enable. Catalog lifecycle includes
command/menu ownership. Manifest-driven menu generation and active-panel selection
context support the title action. README/manual/ledger updated.
Checks in order: `pnpm check` **402/402**; browser smoke **14/14**; native smoke
**1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase4-copy-agent-{check,browser,native}.txt`. Smoke suites unchanged.
Ledger **91/22/2/333/0**, total 448. No lint exceptions.
Deviations: reusable host selection snapshots belong to core `editor`, ahead of
the API facade; `editor/selectionMenu` is an awaited shared menu pipeline.
Snapshots use original source offsets/native document versions; the internal
capture wire still uses normalized offsets/collaboration versions. Untitled
notes must be saved/reopened before a disk reference is available; text-only copy
is supported. Native plain-text editor selections are outside this plugin's scope.
Known issues: Phase 4 markers remains. Phase 5 is completed on main; then continue
Phases 6–8, including suggestion caching/measurement from its record. Manual
acceptance remains unrun; owner should test table selection references, dirty
choices, CRLF and switching two panels before command completion first.

### Phase 4 progress — Source markers, 2026-10-08

Delivered: core marker service, caller-owned atomic sets/actions, per-panel
validated snapshots and activation RPC, plain-text badges and Live Preview
replacement-aware placement. Exact native source edits (including CRLF and
separated edits) now accompany `document/changed`; history remaps old-version
sets and drops deleted ranges. The webview maps wire history and pending local
updates without double-counting acknowledgements. Snapshot revisions prevent
late initial replies from replacing newer sets. Provider disposal clears only its
markers/actions and revokes retained service handles. Bootstrap marks supported
root services replaceable; no Query folder watcher is included.

Seven new units cover source/wire mapping, deletion/anchors, two panels, owner
isolation and revocation, atomic limits, core composition/disposal/re-enable and
replacement-versus-source placement. README/manual/ledger notes updated.
Checks in order: `pnpm check` **409/409**; browser smoke **14/14**; native smoke
**1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase4-markers-{check,browser,native}.txt`. Smoke suites unchanged.
Ledger **91/22/2/333/0**, total 448. No lint exceptions.
Deviations: source history retains 128 native revisions, wire history 512 changes;
unknown old versions are rejected instead of guessed. Public markers use native
source coordinates/versions, while transport converts to normalized positions.
`livePreview.visiblePosition` exposes placement without cross-plugin imports.
Known issues: review Phase 4's indexed-search predicate fast path before the
phase-completing commit; suggestion candidate caching/measurement also remains
from Claude's Phase 5 record. Then Phases 6–8. Manual marker interactions and
provider replacement remain unrun; owner should test badges inside rendered
blocks, two providers/panels, exact disjoint edits and pending local edits first.

### Phase 4 follow-up — Indexed search predicates, 2026-10-08

Closed the DESIGN §13 fast-path gap: a conservative scope-aware query plan tells
the worker/host whether content and metadata are needed. File/path predicates
avoid reads, and tag/property predicates use indexed metadata when available;
missing metadata falls back to a live read. Content queries parse one coherent
current text snapshot rather than mixing it with older metadata. New planning,
read-avoidance and real-worker transport tests preserve nested-scope semantics.
No VaultIndex interface or Claude-owned implementation was changed.
Checks in order: `pnpm check` **411/411**; browser smoke **14/14**; native smoke
**1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase4-indexed-search-{check,browser,native}.txt`.
Ledger unchanged, **91/22/2/333/0**, total 448. No lint exceptions or smoke changes.
Deviations: mixed content queries conservatively read content; metadata-only
queries use the index. Read failures keep the existing unreadable-file count.
Known issues: suggestion candidate caching/measurement from Phase 5, then Phase 4
completion checks and Phases 6–8. Manual acceptance remains owner-run.

### Phase 4 follow-up — Suggestion candidate caching, 2026-10-08

Addressed Claude's Phase 5 consumer finding in our suggestion plugin. Candidate
groups invalidate on index changes/resolution; unchanged files retain prepared
ranking text. Bounded best-50 selection avoids sorting the whole vault, and
`vault.linkText` runs only for displayed entries. Prepared scores retain the
existing fuzzy formula, including CJK and grapheme normalization; single-token
substring scoring avoids building unused highlight ranges. Added score-parity
and cache-invalidation/materialization-count units.

`pnpm exec tsx scripts/measure-suggestions.ts` generates 10,000 in-memory notes
(four headings, one block and one alias each). Warm median/p95 milliseconds:
link "Note" 1.68/2.55; multi-token link 12.37/13.46; empty link 0.43/0.58;
global headings 4.19/5.98; global blocks 1.27/1.64; tags under 0.01. Each query
after one changed file measured 1.39–12.69 ms. Cold candidate construction still
reached 28.87 ms, above the frame budget; full first-open performance remains
Phase 9 measurement work. Log: `docs/checks/phase4-suggest-cache-measure.txt`.
Checks: `pnpm check` **413/413**, formatting/lint/types/contributions. Final smoke
results follow in the Phase 4 completion record. Ledger unchanged **91/22/2/333/0**.
Deviations: exact score/label ties use canonical file paths, allowing link text to
be deferred to displayed entries. No VaultIndex interface changes, lint exceptions
or smoke expansion. No owner data is used by the measurement script.
Known issues: run Phase 4 completion checks/record, then Phases 6–8. Cold suggestion
construction and Phase 5 indexing's 19–23 ms host block remain performance limits;
owner manual acceptance has not run.

### Phase 4 (completed) — Editor feature plugins, 2026-10-08

Delivered: completed the readability gate and the remaining Phase 4 plugins:
inlineTitle (rename/focus/per-panel transfers), tags (render/search), suggest
(link/alias/unresolved/heading/block/tag sources), search (cancellable worker,
query blocks and indexed predicates), pasteHtml (including focused table cells),
copyForAgent (validated selection/reference/dirty choices) and markers (owned
badges/actions and source/wire mapping). Earlier Phase 4 feature records remain
part of this delivery. Every feature is catalog-composed; core markers has a
composition/disposal test. Manifests, READMEs, unit coverage, ledger disposition
and manual scenarios are present. Source repositories and owner profiles remain
untouched. Claude's Phase 5 completion record is on main, so Phase 6 may begin.

Checks in order: `pnpm check` **413/413** (format, lint, all TypeScript
projects, contributions); `pnpm test:browser` **14/14**; `pnpm test:vscode`
**1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase4-complete-{check,browser,native}.txt`.
Ledger: **91/22/2/333/0**, total 448; retained smoke rows are ported/rewritten, in
accordance with the owner's testing instruction. No suites were expanded.
Deviations from DESIGN.md: recorded per unit above. Native tag quick pick; typed
suggestion trigger event avoids dependency restarts; explicit existing block IDs
only; generic Turndown rules plus domain conversion; bounded marker history;
untitled notes require save/reopen for disk references. No new lint exceptions.
Known issues: Phase 6 commands/settings/parity inventory, Phase 7 public API and
Phase 8 packaging/handover remain. Cold suggestion construction reaches 29 ms;
Phase 5 indexing reported 19–23 ms host blocks (full performance acceptance is
Phase 9). Manual acceptance is not claimed. Owner should first test table
projection/undo, two-panel title rename, rich cell paste, dirty Copy for Agent,
then marker/provider lifecycle and query cancellation with the API sample.

### Phase 6 (completed) — Commands, settings and parity inventory, 2026-10-08

Delivered: audited/routed all 60 commands and declared all 53 settings. Added
readable line length, strict rendered line breaks, RTL and schema-owned default
mode; settings reconfigure without replacing document/selection. Links owns the
file-location schemas through public setting aliases, and native note creation
uses them. `links.useWikilinks` now controls suggestion acceptance, with encoded
Markdown destinations and replacement of the whole partial wiki token. Static
formatting/Copy for Agent actions use native webview context menus; Add File
Property joins Copy for Agent and Open as Text in the title. The internal Vim
shortcut consumer is hidden from the palette; pinned-source bindings are retained,
and all verify keys remain unbound.

The manual inventory names every generated command/setting; `docs/PARITY.md`
contains 243 rows, all "not observed". The updater preserves existing owner
observations. TypeScript now checks plugin-local unit files too; corrected one
fake's new settings field and one callback's void return, without weakening any
assertion. The browser fixture only gained schema-default settings fields; the
smoke suites remain 14 browser and 1 native test.
Checks in order: `pnpm check` **421/421** (format/lint/all TypeScript projects,
including plugin-local tests/contributions); browser smoke **14/14**; native
smoke **1/1**, freshly packaged isolated /tmp profile. Logs:
`docs/checks/phase6-complete-{check,browser,native}.txt`.
Ledger **91/22/2/333/0**, total 448 (446 source scenarios plus 2 adapter cases).
Deviations from DESIGN.md: attachment-folder is validated policy only; importing
attachments is not supplied by HTML paste. Strict line breaks applies to rendered
Markdown, not source line structure. Explicit Insert Wikilink keeps wiki syntax;
unresolved Markdown-style suggestions follow normal Markdown opening and do not
create missing files on click. No new lint exceptions or smoke cases.
Known issues: Phase 7 public API/external contributions and Phase 8 packaging/docs
remain. Manual parity is unobserved; cold suggestion/indexing frame-budget limits
remain as recorded. Owner should test resource-scoped settings, native menus,
Vim host collisions and wiki/Markdown suggestion acceptance first.

### Phase 7 — Host-owned actions and code processors, 2026-10-08

Delivered: core editor action registry, native title/selection pickers and contextual
selection labels; callbacks remain in the host with owner cleanup and authentic
selection capture. Code-block processors have caller ownership, duplicate-language
checks, validated data-only RPC, trusted-workspace and source-containment checks,
generation-aware caching, cancellation and late-result rejection. Returned output
uses the normal sanitized renderer; generated tasks are read-only, including nested
embeds. Composition tests cover the updated codeBlocks feature. The manual/parity
inventory updater appends new entries without replacing owner observations.

Checks in order: `pnpm check` **429/429**; existing browser smoke **14/14**;
existing native smoke **1/1**, freshly packaged in an isolated /tmp profile.
Logs: `docs/checks/phase7-contributions-{check,browser,native}.txt`.
Ledger remains **91 ported / 22 rewritten / 2 changed / 333 retired / 0 todo**.

Deviations: contributed title and selection actions use native quick pickers (plus
contextual widget selection menus), avoiding injected webview code. Processor cache
keys also include source URI, line hint and registry generation to prevent reuse
across contexts; sourceLine is an advisory render-context hint, not edit authority.
Generated output is read-only and recursion is limited to eight render ancestors.
No lint exceptions or smoke cases were added.

Known issues: Phase 7 is incomplete. Still required: frozen activation API and
public declarations, isolated external plugin manager and scoped settings, actual
plugin state reporting/events, API-wide unit coverage, API.md and complete sample
plugin. Phase 8 packaging/notices/documentation/handover remains. Owner should test
external action menus and slow/recursive/sanitized processor output after the API
sample is available; earlier manual parity and performance limits remain open.

### Claude audit and fixes, 2026-10-08

Reviewed all 16 commits after 0a2fe64 through 74a6507. Claude added the
feature-specific fixture vault (9a56c91), fixed initial editor registration
(5507fb6) and outline startup (33b4a22), and made Backlinks/Outgoing Links
default off (f9bd92d). The CSS restoration (cfac610) supplies plain bundled
styles with #app specificity, callout icons, heading-aligned line numbers and
title actions. WebM CSP (c15ae2b), indented code (f0efe7f), adjacent footnotes
(53948c1), arbitrary task statuses (ef68330), escaped table pipes (cc91674),
bare URL links (8e91790), error formatting/visible render errors (e587648),
and Copy for Agent formatting (ae615ca) have regression coverage. Kernel
cleanup (057ea39) releases ended effects/fibers; 38839c6 locks readability
limits and reviewed lint exceptions; 74a6507 consolidates Workbench and removes
dead canvas geometry. These are their committed changes, not a claim of owner
visual acceptance.

### Phase 7 — Public API facade and external plugins, 2026-10-08

Committed the restored API with Claude's corrections: frozen API v1, documented
public types, authentic/stale selection checks, per-panel snapshots and states,
resource-scoped plugin overrides, isolated external services and revocation of
retained contexts. Document events cover open Markdown Workbench notes only.
Public declarations import only vscode and one another. All 10 API units pass.

Checks: `pnpm check` **453/453**, including format/lint/types/contributions;
existing browser smoke **14/14**; existing native smoke **1/1**, freshly packaged
and installed in an isolated /tmp profile. No lint exceptions or smoke expansion.
Ledger remains **91/22/2/333/0** (448 rows). Phase 7 documentation/completion and
Phase 8 remain, along with the audit's logging and management-command gaps.
Manual acceptance is unrun.

### Phase 7 (completed) — API documentation and sample external plugin, 2026-10-09

Closed the audit's missing requirements first: §5.7 logging (one
`Markdown Workbench` log output channel, webview records forwarded over the
editor protocol, `markdownWorkbench.debug.logging` gates debug lines on both
sides), §6.5 `Manage Plugins` and `Show Plugin Status` (failed and pending
plugins listed first; selecting one opens its settings), and §25.2 `Use
Markdown Workbench for Markdown in This Workspace` (writes the workspace
`workbench.editorAssociations` entry, keeps other associations). The Linux
browser redo smoke now presses `ControlOrMeta+Shift+Z`; it failed on main for
the same reason. Each requirement has unit tests.

`API.md` documents every v1 member, the external-plugin rules, markers,
actions, code block processors, the error table and a complete example.
`test/fixtures/sample-plugin` is that example as a real extension: it sets
`TODO` markers with a describe action, claims `ticket:` links over
`links/open`, renders `tickets` code blocks and contributes a command; `pnpm
sample` builds it. `sample-plugin.test.ts` runs it against the real facade;
`declarations.test.ts` emits `dist/api` and type-checks a consumer against it.

Fix: the render sanitizer dropped `obsidian:` and other custom-scheme links;
`sanitizer-options.ts` now allows unknown protocols (the link plugin still
decides what opens) with its own unit test.

Checks: `pnpm check` **472/472**; browser smoke **14/14**; native smoke **1/1**.
No lint exceptions; eslint now ignores build output and `.vscode-test`.
Ledger unchanged **91/22/2/333/0**. Phase 8 remains.

### Phase 8 — Packaging, documentation and hand-over, 2026-10-09

`pnpm package` builds a 3.2 MB VSIX (84 files) from an allowlist
`.vscodeignore` and checks `THIRD_PARTY_NOTICES.md`, which
`scripts/third-party-notices.mjs` generates from the packages esbuild
actually bundled. The native smoke ran once against that VSIX
(`MARKDOWN_WORKBENCH_TEST_VSIX`, isolated /tmp profile, own xvfb display):
**1/1**.

README, CAPABILITIES.md (every plugin, default and difference from
Obsidian) and CHANGELOG.md are new or rewritten; API.md and the sample
plugin came with Phase 7. `docs/MANUAL_TEST_PLAN.md` is rewritten by plugin
against the fixture vault, with no phase status sections, and starts with
installing the VSIX and the sample plugin into an isolated profile. The
generated command and setting inventory is kept. DESIGN §13 and §19,
PARITY.md and the plugin READMEs were corrected (Backlinks/Outgoing Links
off by default, CSP `connect-src`, CSS files instead of removed style
objects).

Fixes from a side-by-side with Obsidian on the fixture vault, each with a
unit test: setext underlines stay visible, nested quotes draw a bar per
level, checked tasks are muted and struck through in Live Preview (any
status but a space, with `data-task` for snippets), and rendered blocks get
line numbers. The fixture's claim that comments hide in Live Preview was
wrong: Obsidian shows them faint, as the workbench does.

Checks: `pnpm check` **483/483**; browser smoke **14/14**; native smoke
**1/1** against the packaged VSIX. Ledger **91/22/2/333/0**, no `todo`
rows (`scripts/test-ledger.mjs` needs the unavailable source checkout, so
the ledger was not regenerated). Manual acceptance (Phase 9) is unrun.

### Review fixes, round 1 — 2026-10-09

From the external review of PR #1 (`/workspace/plans/chatgpt-pr-review.md`,
findings A1–C4). Markdown Workbench and Agent PDF Viewer stay separate
extensions (owner decision), so merge-only items were done only where they
improve this extension on its own.

- Kernel: plugin activation is transactional (a failed `apply` releases
  everything it acquired, in reverse order) and teardown mirrors activation
  (services withdrawn and consumers stopped first, then effects and
  children LIFO). `ResourceLedger` records every held resource; invariants
  in `src/kernel/README.md`.
- Plugin precedence (`plugin-order.ts`) is separate from the dependency
  graph (`plugin-graph.ts`, derived from each plugin's `inject`).
- Every host plugin is started and stopped against tracking fakes and must
  leave nothing registered (`test/unit/features/leave-no-trace.test.ts`).
- Manifests declare capabilities; names are plugin `agentBridge`, service
  `AgentHandoff`, command `copyLinkForAgent` (setting
  `markdownWorkbench.plugins.agentBridge.enabled`, renamed with no
  migration because nothing was published).
- The handoff text is specified in `docs/agent-handoff-format.md`, kept
  byte-identical with Agent PDF Viewer and pinned by a test.
- RPC coalesces state notifications into versioned batches; Live Preview
  re-indexes and redecorates only invalidated blocks
  (`RenderInvalidation`), checked against full rebuilds by a randomised
  test.
- The editor is described by an `EditorProvider`; the VS Code panel code
  (`src/host/editor-panels.ts`) is generic and split from `workbench.ts`.
- ESLint rejects floating and misused promises in `src`.

Not done here: an editor-session runtime for several editor kinds, the
PDF subtree import and merged-bundle splitting (merge-only; the webview
already lazy-loads Mermaid, MathJax and code highlighting), and
`exactOptionalPropertyTypes` (129 errors in about 60 files, deferred).

### Load-time follow-up — 2026-10-10

Targeted the recorded 16,000-block open profile: lazy cached heading-fold queries
replace gutter-triggered full metadata extraction; Live Preview caches structural
discovery across renderer registrations and skips unrelated predicates; Prism
loads requested language components in dependency order, preserving extensions,
aliases and embedded syntax. Added unit regressions and reproducible Node state
and Prism diagnostics. The kernel and plugin startup order are unchanged.

Measurements, raw samples, validation and remaining owner re-measurements are in
`docs/perf/after-notes.md`. Chromium aborts under this sandbox's permissions, so
no browser after timing or native `after.json` is claimed. Changes stay in the
working tree at the owner's request; no commit, push or branch command was run.

Checks: formatting, `pnpm lint`, `pnpm typecheck` and `pnpm build` passed.
Fallback unit runner: 170/171 files passed; the platform-layer unit's subprocess
capture is blocked by `EPERM`, while its three compiler fixtures reject the
forbidden APIs when run directly. Existing browser suite: 47 launch failures
from Chromium's sandbox abort, so browser acceptance remains unverified.

### Vim caret follow-up — 2026-10-10

Delivered: a small pure caret-settings/mode mapper, native cursor fields through
the existing `nativeConfigKeys` path, and one measured presentation layer shared
by note and Vim table-cell editors. Normal/visual use a full character block with
readable text in VS Code's cursor background colour; insert uses the native line
width; `R` (insert + overwrite) and pending/counting `r` use an underline.
Vim decides shape independently of native cursorStyle. Native typing supports all
six styles, five blink settings and off/explicit/on movement animation. Selection
backgrounds remain `drawSelection`'s; modal listeners and caret DOM are disposed
with their extensions. `src/kernel` is unchanged.

Added eleven pure mapping/mode/selection tests and a native-settings regression,
plus the one Playwright spec explicitly requested by the owner (an exception to the usual
unit-only expansion policy). Plugin READMEs, `docs/vim-caret.md` and manual caret
scenarios are updated. The defaults/native-settings assertions fail against the
original HEAD manifest, with all four cursor fields absent.

Checks: formatting, lint, all TypeScript projects, build and 66 focused unit
assertions passed. `pnpm exec tsx --test` hit the sandbox's IPC EPERM; the
`node --import tsx` fallback passed. Playwright discovered and built the targeted
spec, but Chromium aborted before executing it in that sandbox
(`sandbox_host_linux.cc:41`, Operation not permitted). Runtime checks were run
later on the box: `docs/vim-caret.md` "Verification" lists the real VS Code and
Cursor comparison with the built-in caret and the Chromium geometry specs. The pinned human-learning checkout is unavailable here; the
installed codemirror-vim 6.3.0 implementation was read directly. No commit, push,
branch command or owner-profile installation was performed, as requested.

### Table editing parity follow-up — 2026-10-10

Implemented the measured Obsidian 1.14.4 table behavior from the owner's
`obsidian-tables-behaviour.md`: persistent widgets with raw focused cells,
aligned serialization on every cell edit, alignment-aware padding and stable
anchors in unchanged cells, document arrow entry, cell-attached row/column grips,
edge add buttons and expanded cell menus. Existing Tab/Enter append, boundary
arrows, pipe escaping, operations and sorting have additional unit coverage.
The decisions, starting differences and regression evidence are in
`docs/tables-diff.md`; the table README and manual plan are updated.

Checks, individually: changed-file Prettier, `pnpm lint`, `pnpm typecheck`,
**82/82** relevant units and `pnpm build` pass. The usual `tsx --test` launcher
cannot bind its IPC socket here; units ran through Node's `tsx` import hook.
Three existing layer-test wrappers cannot spawn their compiler subprocess;
direct negative-fixture compilation rejects DOM, Node and VS Code APIs as expected.
The one targeted browser spec cannot launch Chromium (`shutdown: Operation not
permitted`); no application interaction ran. No native tests or editor apps were
launched, as requested. Kernel unchanged, 815 TypeScript lines; no lint exceptions
or layer-rule changes. Changes remain uncommitted in the working tree.

Deferred/rejected: generic link menu policy awaits a shared editor contribution;
block insertion menus do not fit single table cells; private DOM/pixel copying
is not behavioral parity. Shift+Enter keeps the existing `<br>` encoding, with
reference verification deferred along with Obsidian add-button click effects.
DOM focus, hover, button and drag interactions, native undo, IME and two-panel
edits remain owner-run checks. The pinned human-learning checkout is absent.

### Properties parity with Obsidian 1.14.4 — 2026-10-10 (working tree)

Delivered: the supplied measured spec and probes were read; the existing sheet,
YAML helpers, type store and comparison screenshot were reviewed. The difference
and action table is `docs/properties-diff.md`, also copied to
`/tmp/properties-diff.md`. `/workspace/plans/properties-diff.md` cannot be written
under this session's sandbox roots. The pinned `~/Code/human-learning` checkout
is unavailable; no source repository or worktree was changed.

The sheet has the measured div hierarchy, icon spans, Lucide types, inline
contenteditable text/pill inputs, native typed controls, link pencil and persistent
non-mutating mismatch warnings. The existing vault/name type scope is retained
and pinned. Reserved types cannot be changed; Automatic clears a registry entry;
type changes no longer offer conversion or retain forced-value state, and renames
do not copy preferences between names. Icon and heading menus follow the measured
labels/submenus. Shared workspace collapse persists through validated RPC.

Keyboard/event units cover name-to-value focus, scalar Enter-to-row, field Tab
routing, row motion/Delete/Escape, quiet name rejection, pill addition/focus/edit/
removal and tag normalization. Mod+; opens an inline pending row with indexed vault
name suggestions. Empty rows survive Escape; notes without YAML get a temporary
sheet without text/undo changes. Repeated Add/display calls retain pending rows.
The Properties sanitizer permits only template-created contenteditables in its
existing escaped/sanitized HTML policy. Rich-paste routing excludes non-CodeMirror
contenteditables, preventing a property paste from also editing the body.

Added `test/fixtures/vault/property.md`, updated the plugin README and manual plan,
and added one targeted Playwright spec for the browser-only focus/widget paths
(the owner's explicit exception to the existing smoke-suite policy). No source
browser/native suite was ported; the retired ledger and kernel are untouched.
The kernel remains 815 formatted production lines, under 1,000. No lint limits,
layer rules or reviewed exceptions changed.

Validation: Prettier on changed files, `pnpm lint`, `pnpm typecheck` and
`pnpm build` pass. Selected unit tests pass **149/149**, including Properties,
ported YAML behaviours, rich-paste routing/conversion, menu routing, bootstrap,
host teardown, feature lifecycle/composition and lint/kernel constraints.
`pnpm exec tsx --test` was attempted but its Unix socket creation is denied
(EPERM); unit files were executed sequentially with `node --import tsx <file>`.
The unit log is `docs/checks/properties-parity-units.txt`. Five baseline tests
failed before the fixes, and the renderer-retention test fails on the original
HEAD source; details and evidence are linked in the diff.

Exactly one browser spec was attempted, one worker, no retries. Chromium failed
at launch (`sandbox_host_linux.cc`, shutdown Operation not permitted), before
any assertion; log `docs/checks/properties-parity-browser.txt`. No VS Code,
Cursor or Obsidian was launched, as requested. Actual visual parity, native
clipboard/picker behaviour, DOM reconciliation/focus and IME remain owner manual
checks. Browser failure is an environment limit, not a passing result.

Rejected/deferred: daily-note actions (no daily-note capability), identical
native picker appearance (platform/locale dependent), collapse shared across
unrelated workspaces (existing storage is workspace state), and unmeasured sort
persistence/collation, case-only key rules, fuzzy-name ranking and complex YAML
editing. Existing safe behaviour is retained for those cases. Every fix row is
implemented or pinned by a unit; no commit, push, branch change or publication was
performed, at the owner's instruction.

### Handoff cleanup and explicit reference navigation — 2026-10-10

On local branch `dot/finish-markdown-handoff`, based on the already committed
CI-drop revision `d96386cdf1e49aeef6bc5597e1c64dbe6c665618`: corrected stale
handoff claims, reconciled unit-default coverage with existing owner-approved
browser/native suites, and made unconditional pre-push `check:full` wording
consistent. Native suites stay out of CI; shared worktrees use sequential
checks and isolated displays/profiles without killing unrelated servers.

Added **Open Copied Agent Reference**, an explicit command over the public API
host plugin. It parses the existing `@path#start-end` format (including quoted
references), preserves full URI semantics, rejects malformed ranges and
relative escapes, reuses native symlink containment, and prompts for duplicate
paths across workspace folders. Candidate containment and workspace membership
are rechecked after the picker. Inclusive line ranges are resolved only after
editor readiness and flush, including CRLF. The command neither intercepts
native chat links nor implements a global history stack.

Native undo diagnosis found a duplicate-forwarding path: handled CodeMirror
history shortcuts still reached VS Code's unconditional webview key forwarding.
Added a narrow document-level guard and pure platform/modifier/non-Latin-layout
and disposal units. Preserve the manual one-logical-edit requirement; native
before/after evidence is pending, so this is not yet a native fix claim.

Validation so far: `git diff --check` and six focused pure units pass using
Node's built-in TypeScript stripping in temporary copies, with no installs.
Full formatting, lint, types, unit, browser and native checks await dependency
installation, currently blocked by approval-review cancellation. No browser or
native suites were added or run, and no push, merge, publication, owner-profile
installation or annotation-system work was performed.

### Local precise-jump history and deterministic reveal delivery — 2026-10-10

Owner chose separate in-memory per-document/pane histories, with native VS Code
cross-file navigation. Implemented editor-owned Back/Forward commands and title
arrows (100 entries), explicit jump capture, departure selection/geometric scroll,
forward truncation, source-edit rebasing and replay suppression. Session nonce,
source version, interaction generation and measured-layout acknowledgment guard
restores. Pane close clears history; webview recreation retains the host stack.
Vim Control shortcuts and Command shortcuts are unchanged. Agent/API jumps record
by default; the earlier opt-in agent-jump-setting proposal is superseded.

Replaced URI mailboxes with native-panel-addressed, webview-session-aware reveal
requests. Newer intents and disposal cancel old work; cold startup and reload
readiness are separate. Missing fragments produce a diagnostic. Ordinary persisted
views refresh geometric anchors at scroll/update settle and pagehide, using the
existing bounded pinning implementation. No annotation or shared global history
implementation is included.

Dependency installs remain blocked by approval-review cancellation. Direct Node
TypeScript-transform execution passes focused pure units and the real contribution
generator's check. Syntax checks and git whitespace checks pass; full Prettier,
lint, types, all unit/browser/native and computer-use acceptance remain unrun.
The owner authorized draft-PR publication before full validation and requested
Mac verification next. A draft is explicitly unverified; merging still requires
that verification. No application behavior is claimed verified by these checks.

### Mac validation repairs — 2026-10-11

The recovered precise-jump change now passes the required local `check:full` on
macOS arm64 with VS Code 1.141.0: 847 unit, 115 browser and 18 native tests. The
throwaway credential-free profile uses the owner's approved, opt-in
`VSCODE_TEST_MOCK_KEYCHAIN=1`; no personal profile or Keychain is used.

Native verification exposed a real heading navigation regression: the target
selection and viewport were applied, but subsequent focus restored the previous
viewport. Link/source navigation and local-history restoration now establish
focus before applying their selection and scroll. The existing native outline
centering regression verifies middle, early and final headings. Vim's macOS
host-shortcut bindings now preserve Control instead of consuming Command;
generated-contribution unit coverage protects Control+O/I and Command+I.

Other Mac repairs align native font comparisons with explicit matching editor
sizes/line heights and screenshot pixel comparisons with CSS pixels on Retina.
The existing assertions remain in place. Copied-agent-reference parsing, UUID
creation on the browser harness origin, strict formatting/types and narrow undo
coverage were also validated in the recovered change. Cursor and manual desktop
acceptance, including native Look Up, remain separate pending work; these results
do not claim them complete.

### Independent review follow-up — 2026-10-11

The current code reproduced the review's front-matter reveal acknowledgement
failure and loss of the Forward destination after an interrupted Back. Reveals
now compare the effective post-dispatch selection, including caret filters.
History preserves the departure snapshot before restoration and maps that
snapshot through source edits until an acknowledged replay or explicit new jump.
Cross-plugin unit coverage lives in `test/unit/editor/reveal.test.ts`; host and
pure-history regressions cover movement before a failed acknowledgement.

The native harness now waits for editor closure and for measured caret geometry
without widening its geometry tolerances. Mock Keychain remains an explicit
throwaway-profile opt-in; the duplicate unconditional macOS option was removed.
The post-review `check:full` passes on VS Code: 850 unit, 115 browser and 18 native
cases. Cursor startup and installed-build manual acceptance remain separate gates.

## Mac verification follow-up (2026-10-11)

The independent review fixes add generation-safe pane restoration, renderer
incarnation routing, early link intent ownership, exact reference containment,
and acknowledgement of the effective frontmatter caret. Interrupted Back keeps
its departing Forward destination unless the renderer proves no restore began.
A desktop-found search regression now retains the pre-query origin through
passive previews, including Enter, arrow buttons, Cmd+G and F3 acceptance. Reader
input, edits and panel disposal retire that pending origin.

Final local `check:full` passed 862 unit tests, 115 browser tests and 18 native
VS Code tests. The production VSIX Cursor run passed 16 tests with two editor
startup timeouts; both passed one isolated retry. Keep that instability visible.
CUA on the installed VS Code build verified heading/search history, branching,
independent panes, copied line selection and containment rejection, native
Back/Forward coexistence, Vim Control+O/I, and native Undo/Redo.

Cursor's visible sign-in overlay blocked remaining manual native-menu checks.
Built-in Markdown Cmd-click opens custom editors, but the host does not deliver
its precise heading/PDF fragment through the public custom-editor callback.
Physical gestures and exact sub-frame interruption timing remain unverified.
No commits, publication or merge were performed; final exact-head CI and the
coordinated merge remain the parent's responsibility after authorized publishing.

## Native precise-link integration (2026-10-11, validation in progress)

A window-scoped links plugin supplies ordinary DocumentLinks for local inline
Markdown heading/block targets from the built-in editor. Stateless signed source
version tickets avoid a bounded mailbox eviction failure. Native line/column
ranges remain with VS Code. Source-group ownership survives the host's separate
definition gesture to the same target, while unrelated tab/group changes, source
edits and reader caret movement cancel pending work. The existing exact-panel
reveal router handles destination acknowledgement and renderer generations.

New parser, ticket and gated-preflight cancellation units plus explicitly approved
browser/native regressions cover the integration. Full local checks and final
installed-VSIX desktop acceptance must complete before publication; this section
does not claim those new gates have passed yet. The previous verified snapshot is
preserved separately.

## Wiki suite on the workbench (2026-10-11)

Markdown Workbench now speaks the version-1 bridge envelope in
`docs/bridge-envelope.md` and adds five window plugins: bridge, wiki, assets,
scratch and marp. Agent PDF Viewer stays a second extension. The workbench
calls `vscodeEmbedPdf.bridge.envelope` only when that command is registered,
and it publishes `markdownWorkbench.bridge.envelope` without opening a chat.
Copy Link for Agent is unchanged. Wiki copy, asset import, scratch promotion
and Marp export never start an agent and never write the owner's vault.

A missing `.wiki/layout.json` is the legacy preset. A file that does not parse
is a diagnostic and is not guessed. Assets and scratch directories are created
only on the explicit command. A Marp deck inside the bundle is reported when
it lacks `type` and `generated` provenance; nothing adds that frontmatter.

`pnpm check` passed: format, lint, typecheck, 937 unit tests and contributions.
`pnpm test:browser` on this machine: 113 passed, 3 failed. The failures are
1–3px caret and line-number geometry in `font-size.spec.ts` and
`stable-blocks.spec.ts`. This change does not touch the webview renderer.
GitHub Actions browser on main is green, so those three are this VM's font
metrics, not a suite regression. `xvfb-run -a pnpm test:vscode`: 18 passed,
1 failed. The failure is Playwright 1.60 rejecting the key name `Left` in
`Alt+Left` inside `test/vscode/native-links.spec.ts`, after the heading
reveal had already succeeded. The installed extension activated and the other
native specs passed. Real VS Code specs are not in CI.

## Mermaid Vim source entry (2026-10-11)

Normal-mode single-step j/k/gj/gk now reuse Live Preview's reveal-aware block
entry through its injected service. The per-editor Vim adapter preserves Vim
command bookkeeping and leaves counts greater than one, operators and visual
selections with the dependency's existing behavior. It removes its listeners
and restores the adapter method on disposal. No Obsidian implementation was
copied; a disposable Obsidian 1.12.7 vault confirmed source-entry behavior.

Focused regressions cover both directions for Mermaid and HTML, source reveal,
ordinary counts/operators/visual selections/source mode, and existing caret
behavior. The installed isolated VS Code VSIX was checked with actual j/k/gj/gk
input: line 9 enters fence line 10, and line 15 enters fence line 14.

The required local pnpm check:full passed once: formatting, lint, types,
887 unit tests, 125 browser tests and 19 native VS Code tests. Evidence is in
the Mac task's mermaid-diagnosis-2026-10-11/check-full.log. Publication remains
a manual handoff; no remote branch was written by this task.

## Grokbot checkpoint (2026-10-11)

The owner stopped implementation and broad testing to hand over the current
`codex/editor-polish-links-tables` branch. Proportional reading defaults,
explicit-font preservation, compact properties/tags, caret-link Mod+Enter and
visible code selections are implemented. Nineteen focused unit tests and
eighteen focused browser tests passed, as did lint and typecheck. Table behavior
is still pending measured Obsidian findings. The final full gate and desktop
acceptance have not run for these changes; they are not installed in Cursor.
See `docs/HANDOFF_GROKBOT.md` for exact bases, evidence, capability limitations,
publication restrictions and the bounded successor checklist. The immediate
checkpoint follows the owner's explicit instruction to commit with lightweight
sanity checks instead of running the normally required full pre-commit gate.

## Vim table source motion (2026-10-12, working tree)

Implemented from the Obsidian 1.14.4 measurements in
`docs/obsidian-measurements/tables/vim-obsidian.md` and the raw A/B/C/G/H/I/J/K/L
logs. The implementer used measurement notes and logs as inputs and copied no
Obsidian code, CSS or assets; this describes implementation inputs, not the
measurement author's source-reading provenance. P cases are present in
`vim-cases.json` but absent from the raw log in this checkout; source mapping
units cover every documented column for the measured header and last row.

Live Preview exposes an optional persistent-widget query. Vim corrects only
Table layout overshoots to clamped source-line arithmetic, including counts,
operators, visual mode and display-line motions; Mermaid/HTML single-step
reveal and other widgets retain their behavior. Tables defer collapsed normal
source landings into their existing cell projection, reject pointer/projection
transactions and pending modes, and cancel stale work or disposed views.
In-cell normal counts and g prefixes hop one row. Operator/visual cell-buffer
behavior and EOF/start-of-note prose separators remain deliberate differences.

Added unit coverage for the pure column/delimiter mapping, arithmetic overshoot
decision, rendered-widget query, navigation routing and deferred entry guards
and cancellation. The owner-requested `tables-vim.spec.ts` adds 19 measured
browser regressions for entry/exit, offsets, counts, operators, visual source
traversal, paragraph motion and search. Plugin READMEs, `docs/tables-diff.md`
and the measurement note record the implementation and deliberate differences.

Validation: lint and typecheck passed, including the browser spec. Focused
units passed using `node --import tsx`; `pnpm test` cannot create tsx's IPC
socket in this sandbox. The equivalent full unit-file run passed 208/210 files;
unchanged `test/unit/layers.test.ts` fails because nested compiler diagnostics
are empty here, and unchanged `test/unit/webview/fonts.test.ts` expects the
previous prose-font fallback. Chromium cannot launch (`sandbox_host_linux.cc`,
operation not permitted), so the browser regressions, existing browser suites
and the parity probe remain for the parent's run. Native suites and
`check:full` were not run, as instructed. No commit or push was made.

## PR #16 review fixes (2026-10-12)

Bounded fixes for the two ChatGPT Pro reviews at PR head `f2244e8`. Live
Preview excludes fold-hidden widgets and exposes disjoint folded spans. Vim's
per-editor adapter uses fold-aware source targets, preserving fold skips when
counts also cross a visible table. Resolved motion policy is captured at the
pinned dependency's input-state reset, including mappings/macros and operators.
Source `j/k` retain `lastHPos`; adjacent single-step `gj/gk` table entry retains
the adapter's resolved column. Display counts, wrapping, half-page scrolling
and page motion keep native layout semantics. Disposal restores both hooks.

Deferred table entry keeps `queueMicrotask` with a cancellation generation for
selection/document changes, blur, mode transitions and disposal. The callback
rechecks all selection ranges, document identity, composition, focused content,
settled normal mode and active-table state; the existing entry path requires a
current rendered controller. The delimiter entry compatibility rule and blank
separator/host undo behavior are unchanged.

Links provides an injected caret-following service. Tables optionally consumes
it for cell Mod-Enter with the cell's own document/caret and the same open path.
The outer contentDOM focus guard remains. New unit cases cover fold/table
motion, resolved source/display goals and hook disposal, secondary-caret/focus/
mode cancellation, and cell link following with outer focus rejection.

Deferred as requested: spanning-widget visual painting, comparator-oracle
changes, collaboration/two synchronized panes, exhaustive macro/dot/IME and
off-screen search coverage. No browser/native coverage was added.

Validation: formatting, lint, typecheck and the direct-loader contribution
check pass. Added 18 unit regressions and updated the optional-dependency graph
assertion. All focused modules pass. `pnpm check` reaches `pnpm test`, which
cannot create tsx's IPC socket (`listen EPERM`). Running the same complete file
list with `node --import tsx --test --test-concurrency=4` passes 211/212 files;
only unchanged `test/unit/layers.test.ts` fails because its nested compiler
returns empty diagnostics, matching the previously recorded sandbox issue.
Browser, native and `check:full` remain for the parent's exact-head run as
instructed. No browser/native suites, push or merge were run.

Commit is blocked in this sandbox: `git add` cannot create the worktree's
`index.lock` in the read-only shared Git directory outside the writable roots.
Changes remain in this worktree; a complete patch and proposed commit message
are saved in `/workspace/plans/pr16-review-fixes.patch` and
`/workspace/plans/pr16-review-fixes-commit.txt` for the parent.

## Git diff round-5 integration and readability — 2026-10-12

Integrated the owner's approved main merges into `feat/git-diff-editor` without
conflicts. The initial `pnpm check` found two readability violations: the shared
block module had 406 counted lines, and destination parsing had complexity 16.
Table delimiter recognition now has a dedicated module with a cell predicate;
angle destinations have a separate scanner. Both retain the previous behavior,
including short GFM delimiters, escaped angle closers and malformed destination
rejection. Added unit cases for these boundaries; no browser/native cases added.

The round-5 parser, citation and filename fixes remain in this branch. Review
packets and the regex audit are under `/workspace/plans/review-gitdiff-{1,2,3}-round5.md`.
The release gate is the sequential `xvfb-run -a pnpm check:full`, with an isolated
native test profile. Its complete output is `/workspace/plans/gitdiff3-check-full.log`;
only a passing gate authorizes the normal push and the owner's approved merge.
Final counts, merge hashes and package evidence are recorded in
`/workspace/plans/merge-2026-10-12.log`. The upstream Markdown parser's known slow
100k-space-line parse and owner-run manual acceptance remain separate limits.

## Vim table word motions (2026-10-12)

Normal-mode `w`/`W`, `e`/`E`, `b`/`B` and `ge`/`gE` now navigate word
endpoints across rendered cells in row order, wrapping between rows. Counts
span cells; cells without words are skipped. Table edges clamp without changing
text, appending rows or creating prose separators. Operators, visual/insert
modes and unrelated pending commands retain the cell Vim buffer's behavior.
The projection uses the current cell session's text so retained whitespace does
not shift word offsets. Command routing clears completed counts/g prefixes
before a cell adapter is destroyed.

Small words use the installed Vim adapter's Unicode alphabetic/number
classification, so contiguous CJK (including `每个环境共用`) is a word;
WORDs group punctuation. Endpoints respect grapheme boundaries for astral
letters, emoji and combining accents. This is adapter-compatible segmentation,
not dictionary-based Chinese word splitting. No Obsidian code/assets were used.
The prescribed `~/Code/human-learning` checkout is absent on this machine;
implementation was based on this repository and its pinned installed dependency.

Failing-first evidence: five newly approved browser cases all failed on the
original implementation for `w`, `W`, `e`, `b` and `ge`. Five pure endpoint
regressions failed against the initial unimplemented helper, then passed after
implementation. Additional units cover routing guards and combining graphemes;
browser cases cover counts, blank cells, punctuation, CJK/Latin text and
operator/visual isolation. Validation results follow after the final gate.

## Table grid clipboard shortcuts (2026-10-12)

Column/row handles and rectangular cell selection focus a non-editable grid,
which does not reliably receive Chromium copy events. Grid Ctrl+C/Cmd+C now
claims the key and snapshots TSV through the existing validated Editor host
clipboard service. Copy preserves text, focus and grid selection; ordinary
cell-text copying keeps CodeMirror behavior. HTML/Markdown clipboard flavors
remain a future enhancement; the native clipboard API currently writes text.

Owner explicitly authorized new failing-first unit, browser and feasible native
coverage for this bug. Three new units failed before the fix; all six clipboard
units pass afterward. Three browser cases failed with an empty host clipboard.
The new installed VS Code case failed to paste the selected column before the
fix. The browser scenarios cover both modifiers, row/rectangle/single-cell
selection; the native scenario pastes the OS clipboard into ordinary prose.
Full validation results will be recorded below before committing.

The pinned human-learning checkout is unavailable at ~/Code/human-learning in
this environment. This fix uses this repository's existing table implementation;
no source, browser or native suite was ported and no reference repository changed.

## Selected table cells and inline code (2026-10-12)

Selected table cells now expose their selection background through rendered
inline code, preserving its foreground, font and spacing. The rule is scoped to
selected cells and excludes preformatted blocks; unselected code regains its
normal theme background when selection moves. Bold, links and MathJax output
already have transparent backgrounds and need no style changes.

The owner explicitly requested a failing-first browser regression. Both dark
and light cases failed against the original CSS on the computed code background
and pass with the fix. The tests use real column-handle selection, cover header
and body cells, inspect code/bold/link/math backgrounds and text contrast,
verify preserved foregrounds and bold weight, and check unselected/restored code
and unchanged source. Updated the Tables README and manual acceptance steps.
No Obsidian code, CSS or assets were copied. The pinned human-learning checkout
is absent from this environment; this is a local CSS correction, with no source
porting.

Validation: dependency installation and the two focused Chromium regressions
pass. Full required checks are recorded after completion in the task report at
`/workspace/plans/cell-code-report.md`.

## PR #30 round-two review fixes (2026-10-13)

Merged origin/main first, retaining the word-motion record alongside the incoming
clipboard and selection-color records and both relevant browser README entries.
Replaced raw word-key interception and synthetic Escape with a per-editor hook
that captures resolved moveByWords commands at Vim's input reset and routes their
normal-mode cursor landing. Counts, mappings, original macro keys and Vim command
bookkeeping remain in the dispatcher. Operator, visual, insert, composing and
multiple-selection cases retain the cell buffer. Hook disposal restores the
adapter and chains/restores the existing block-motion input observer.

Cross-cell word movement retains the cell editor and adapter so a synchronous
mapping or macro continues in the destination buffer. Retargeting suppresses
source writes during the buffer swap and retains the captured position object
for subsequent edits. Edge clamping now keeps the current position if the table's
word endpoint lies opposite the requested direction; valid endpoint clamping
when still ahead is retained. New unit regressions cover same-cell and cross-cell
record/edit/replay, both mapping directions, nonword mappings, all eight counted
motions, mode/selection guards, observer disposal, mixed empty edge cells and
retained whitespace.

Validation is limited by the owner's explicit instruction: no pnpm check,
check:full, full-repository lint or native suite. Root, webview-plugin and test
TypeScript checks pass; ESLint passes on the seven changed TypeScript files;
26 units across the three changed test files pass; all 26 cases in the existing
tables-vim Chromium browser spec pass. Exact commands, the report and full branch
diff are recorded in
/workspace/plans/review-pr30-round2.md. The pinned human-learning
checkout remains absent; only this repository and its installed Vim dependency
were read. No Obsidian code, CSS or assets were copied.

## Task checkbox focus investigation (2026-10-13)

The owner authorized a failing-first Chromium spec and limited validation to
TypeScript, changed-file lint, related units and that browser spec. The new
`tasks-scroll.spec.ts` constrains the harness panel so CodeMirror actually
scrolls, opens 220 wrapped Chinese tasks, scrolls to the middle and clicks one
visible task six times. It checks the complete source, scroll within four pixels,
unchanged selection and retained editor focus, with start/end/range selections
and Vim both enabled and disabled, using immediate and held mouse clicks.

All six cases failed before the fix on lost editor focus. An event trace showed
native mousedown transferring focus to the checkbox, then widget replacement on
toggle removing the focused input and leaving focus on the body. Cancelling the
inline checkbox's mousedown default preserves editor focus and still lets click
activate the checkbox. The edit already changes only the task marker without a
selection or scroll request; inherited WidgetType.ignoreEvent already excludes
checkbox events from CodeMirror mouse selection. No coordinate, widget height,
equality or pointer-selection changes were justified by the evidence.

The reported intermittent jump to the bottom did **not** reproduce in this
Chromium runtime, including repeated and held clicks with an off-screen caret.
The fix addresses a confirmed focus/caret defect and removes native mouse-focus
scrolling from this path; it does not establish the root cause of the reported
bottom jump. Reproduction in the affected app/runtime remains outstanding.

Validation: root, webview-plugin and test TypeScript checks pass; ESLint on the
two changed TypeScript files passes; all ten related task units pass; build and
all six cases in the new Chromium spec pass. No new pure logic needed unit
coverage. No broad checks, native suite, commits or pushes were run. The pinned
human-learning checkout is absent; only local code and the installed CodeMirror
dependency were read.

## Table grid collapse review fixes (2026-10-13)

Arrow collapse now saves a caret offset belonging to the target cell: zero
backward and its text length forward. Reopening a grid anchor clamps that saved
offset to the current cell length, including after an intervening source edit.
Collapse retains grid mode so the next Shift+Arrow extends cells. Printable
characters and Enter open a single selected cell and deliver the initiating key
to its keyboard handlers; unhandled printable input is inserted once with the
cell's normal input transaction. Enter uses the existing cell navigation keymap.

The owner explicitly authorized three Chromium regressions with Vim disabled.
They cover the abcdef/z collapse-and-extend sequence without runtime errors,
typing x after Left collapse, and Enter navigation after Left collapse. Three
new unit cases cover directional offsets, source shortening and reopening the
shorter anchor. Error collection starts after harness initialization to check
the keyboard sequence; an unrelated existing Vim-entry Context-disposal error
during feature initialization remains outside this fix. No reference code or
assets were copied; the pinned human-learning checkout is absent here.

Validation stayed within the owner's targeted scope: npx tsc --noEmit (root,
webview plugins and tests), ESLint on the three changed TypeScript files, all
86 table units, pnpm build, and all 59 tables-*.spec.ts Chromium cases including
column Cmd+C and tables-vim pass. The existing external-edit/remount case passed
on the first two-worker run, failed intermittently on the second, and passed
with all 59 cases on a serial rerun (--workers=1). No changes were made to that
case or its implementation. No pnpm check, full lint, native suite, commit or
push was run.

## Git diff editor main integration — 2026-10-13

Continued the already-started merge of origin/main (7b0e300). The sole conflict
was adjacent implementation records; retained both the branch's round-five
record and every incoming table, Vim, clipboard and task record. All incoming
code merged automatically. The owner requested the merge commit before targeted
diagnosis and validation, and explicitly excluded pnpm check and repository-wide
lint. Those targeted results will be recorded in the next phase. No push.

## Git diff editor targeted regression diagnosis — 2026-10-13

Continued from merge commit 8ce6f07, retaining main's table, Vim, clipboard and
task behavior alongside the rendered diff editor and inline Git features.
Reviewed the prior agent's edits: removed its temporary native-caret diagnostic
print and retained the three valid table screenshots, refreshed by verification.
No source behavior change or test assertion weakening was needed.

Classification of the eight failures in gitdiff3-check-full.log:

| Spec and original line         | Classification                         | Evidence                                                                                                                              |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| git-inline.spec.ts:25          | Intermittent native command acceptance | The final Close All Editor Groups palette stayed open; the same spec passes on main and the merged branch.                            |
| settings-commands.spec.ts:78   | Environment: VS Code renderer crash    | Target crashed; an archived startup log also records renderer termination with signal 9. The process that sent the signal is unknown. |
| settings-commands.spec.ts:282  | Cascade from the missing renderer      | workbenchPage returned undefined after the crash.                                                                                     |
| tables.spec.ts:62              | Cascade from the missing renderer      | Same undefined-page failure.                                                                                                          |
| tables.spec.ts:124             | Cascade from the missing renderer      | Same undefined-page failure.                                                                                                          |
| tables.spec.ts:200             | Cascade from the missing renderer      | Same undefined-page failure.                                                                                                          |
| vim-caret-vscodevim.spec.ts:96 | Cascade from the missing renderer      | Same undefined-page failure.                                                                                                          |
| vim-caret.spec.ts:255          | Cascade from the missing renderer      | Same undefined-page failure.                                                                                                          |

These classifications are supported by the prior successful 22-case retry, a
nine-case comparison at origin/main 7b0e300 in /tmp/gd3-main, and a fresh nine-case
merged-branch run before the helper changes. No branch-specific or reproducible
main product regression was found. The earlier post-merge investigation also
caught an intermittent restore/save failure; it did not recur in either
comparison. Its archived trace remains in
/workspace/plans/gitdiff3-native-first-failure.

The shared native command helper now waits until the requested result is the
input's active descendant, then accepts it once with Enter. This avoids mouse
acceptance timing without replaying toggles or editing commands. Missing-window
lookup now rejects explicitly with the startup-log location instead of returning
undefined, and ignores closed pages and DevTools. Two unit tests cover lookup
and the diagnostic. A later ten-case native run passed diff-editor, inline Git,
all tables and Change Setting but exposed three more timing failures: the
settings palette did not open, and the built-in carets were hidden in both
comparators. Native helpers now explicitly activate the isolated window and
verify document focus before opening notes and measuring built-in carets;
palette opening first leaves the webview through the status bar. Caret geometry
and behavior assertions retain their original tolerances. The failed run and
traces are archived in /workspace/plans/gitdiff3-native-focus-failure. Window
activation fixed the palette failure, but the caret failures persisted. A
focused diff-editor/caret diagnostic established the actual cross-spec cause:
Source Control's commit-message box is the first Monaco editor, before the note.
The diff-editor test exposes it by opening Source Control. Both native caret
comparators now select the visible Monaco editor containing the fixture line,
and measure its own cursor and text origin. This fixes a test-harness regression
exposed by the branch's diff-editor scenario, without changing product behavior
or hiding Source Control. Diagnostic prints were removed; evidence is in
/workspace/plans/gitdiff3-caret-diagnostic.log. Renderer crashes still fail the
suite; they are not hidden by retries or automatic relaunch.

Validation: pnpm build, pnpm typecheck, ESLint limited to the changed TypeScript
and MJS files relative to origin/main (plus the new unit file), and all 1,114
unit tests pass. All 97 relevant browser cases (tables-_, git-_ and vim-*,
workers=1) and all ten targeted native cases pass, including
git-diff-editor.spec.ts and the new main table-column clipboard case. Suites
ran sequentially with 900-second timeouts. Native runs use a private Xvfb
display and the harness's isolated profile. No new browser/native cases were
added. The pinned ~/Code/human-learning checkout is absent here; no reference
repository, code or assets were modified or copied. No pnpm check, repository-wide
lint, push or publication was run.

A repeated full unit run hit the existing rendered-row fuzz child-process
20-second deadline on linkopen/adv→adv+ (1,113 passed, one timed out), after two
full 1,114-pass runs. Its evidence is saved in
/workspace/plans/gitdiff3-unit-timeout.log. No fuzz input, assertion or timeout
was changed. The final pnpm test rerun passed all 1,114 tests, including the same rendered-row
fuzz target. Final build/typecheck/targeted-lint/unit/browser/native logs and
both nine-case branch/main comparisons are in
/workspace/plans/gitdiff3-targeted-validation/. Final verification changes only
native helpers/spec selectors, two units, this record and the three reviewed
table screenshots. No product implementation change was necessary.

## Rendered diff review fixes — 2026-10-13 (working tree)

Read the complete review at `/workspace/plans/review-diff-editor-pro-answer.md`.
Diff fragments now retain body thematic breaks and setext headings; whole-document
rendering still strips actual frontmatter. Reference definitions are parsed into
fresh Markdown-It environments instead of appended to fragment source. Opaque
blocks also exclude appended footnote context.

Each panel follows native document edits, Git repository events and a scoped
working-file watcher, retaining the existing reread/version/disposal guards.
Independent side resolvers reuse NoteResources vault resolution and containment.
Local images receive webview URLs; Git images read bytes at the side's revision.
Resource roots include only the extension bundle and those vaults, with the
existing restricted image CSP permitting webview and data URLs. Unresolvable or
failed images expose their escaped source fallback. Panel messages now use shared
schemas in both directions. Assets absent from the current vault index retain
that explicit fallback, including historical assets no longer indexed.

Removed the absolute `.vscode-test` symlink from the index with `git rm --cached`
and added an exact ignore entry for the symlink as well as the existing directory
entry. Added nine unit regressions covering fragments, unchanged unclosed fences,
closed native document refreshes and subscription cleanup, independent image
resolution/revisions/roots/fallbacks, service lifetime, message validation and
cache tracking. Updated resource/diff READMEs and owner-run manual scenarios.

Validation: `pnpm typecheck` passed; ESLint on only the 19 changed TypeScript files
passed; `pnpm test` passed all **1,123** tests, including the final revision-image
assertions. Logs: `/tmp/gitdiff-review-{typecheck,eslint,test}.log`. Git whitespace
checks passed. No pnpm check, repository-wide lint, browser/native suite, commit,
push or publication was run. The pinned `~/Code/human-learning` checkout is absent;
only this repository and its installed dependencies were used, with no reference
repository modified or copied.

## Obsidian table document jumps and Properties gutter — 2026-10-13 (working tree)

The temporary table cell owns a separate Vim buffer. Its resolved-motion hook
previously routed only word movement, so `gg` and `G` used the cell's local
one-line document. The same hook now routes normal document-line motions after
Vim resolves prefixes, counts and mappings. The projection waits for Vim's
command bookkeeping to finish, closes the cell, clears the active table, and
focuses the outer caret on the requested source line's first non-whitespace
character. Uncounted `gg` targets line 1, uncounted `G` the last line, and counts
clamp to the source document. A table-source destination stays in the outer
editor. Operators, visual and insert commands retain their existing routing.

The line-number gutter previously treated Properties like every other rendered
replacement block and labeled it with its first source line (`1`). Gutter labels
now exclude the parsed frontmatter range, including its closing delimiter;
subsequent lines keep their real source numbers. Updated the existing font-size
numbering assertion and both plugin READMEs.

Owner-requested regressions extend `tables-vim.spec.ts` for both document edges,
counts, clamping, continued outer movement and table-source destinations.
`gutter-selection.spec.ts` checks an unnumbered Properties widget followed by
source lines 8 and 9. Units cover resolved document counts/mappings and
frontmatter text/widget labels. The prescribed `~/Code/human-learning` checkout
is absent here; implementation used this repository and its pinned Vim package.

Validation: typecheck and ESLint on changed TypeScript files pass; `pnpm test`
passes all 1,130 tests. The initial targeted browser run passes all 52 cases in
`tables-vim`, `gutter-selection` and `font-size`. After the final routing change,
33/34 table cases pass, including both new table-source destination cases; one
existing `k` case times out in harness `page.goto` before editor assertions and
passes on an isolated rerun (1/1). No `pnpm check`,
repository-wide lint, native suite, commit or push was run, as instructed.

## P1 synchronous table Vim document handoff — 2026-10-13 (working tree)

Read `/workspace/plans/review-obsidian-parity-pro-answer.md`. Document jumps now
release the logical cell session, clear the active table and place/focus the
outer caret synchronously. The injected Vim service redirects subsequent key
resolution from the old cell adapter to the outer adapter before a mapped or
replayed sequence dispatches its next key. Only cell editor/adapter teardown
and redirect release wait for a microtask, so the current motion can finish its
bookkeeping. The dispatcher hook is context-owned, adapter-scoped, restores on
stop and preserves other panels when they stop out of registration order.

The owner explicitly requested two browser regressions. Both fail against the
original code: Q -> ggx changes alpha to lpha instead of deleting the first
prose character; Q -> ggG leaves the caret on line 1 instead of the last line.
They assert the complete source, focused outer editor, absent cell editor and
final source caret line. Seven unit cases cover both mappings and macro replay,
a counted second jump followed by editing, redirect release, unaffected adapters
and out-of-order panel disposal. Plugin READMEs describe the handoff contract.
The prescribed ~/Code/human-learning checkout is absent here; only this repository
and its pinned Vim dependency were read. No reference code or assets were copied.

Validation: `pnpm typecheck`, ESLint on only the seven changed TypeScript
files, `pnpm test` (all 1,137 units), `pnpm build` and all 56 Chromium cases in
`tables-vim`, `gutter-selection` and `font-size` pass. The final browser run used
`npx playwright test -c test/browser/playwright.config.ts tables-vim.spec.ts
gutter-selection.spec.ts font-size.spec.ts --workers=1`. Logs are saved as
`/tmp/obsfix-p1-{typecheck,eslint,test,build,browser}.log`; the failing-first
evidence is `/tmp/obsfix-p1-browser-before.log`. No pnpm check, repository-wide
ESLint, native suite, commit or push was run, as instructed.

## P1 round-two table Vim insertion handoff — 2026-10-13 (working tree)

Read `/workspace/plans/review-obsidian-parity-round2-pro-answer.md`. Redirecting
only command lookup left the dependency's mapping executor and macro replay with
cached cell adapters and mode objects. The dispatcher now supplies forwarding
adapter, state and mode objects that follow the destination at the next key
lookup. The handing-off motion finishes its cell bookkeeping first; subsequent
mode checks, literal insertion, special-key fallback and separately recorded
macro insert changes operate on the outer editor synchronously. Real cell state
is retained for teardown, and the context-owned hook still restores correctly
when panels stop out of order. This preserves the dependency's mapping and macro
execution rather than reconstructing recorded insert edits from key strings.

All three owner-requested Chromium insertion regressions failed against the
original code and pass with the fix: Q -> ggiZ<Esc>, Q -> ggciwZ<Esc> and a macro
recorded with actual typed text, then replayed from a cell. They assert the full
outer document (including unchanged table cells), outer focus and final normal
mode. The existing mapping browser cases also cover gg2Gx alongside ggx/ggG.
Seven added unit cases cover insert/replacement mappings and macro insert changes,
including Space/Enter/Escape, plus horizontal goals across blank lines. The first
full browser run exposed that binding stored motion functions changed their
identity and reset vertical goals; binding is now limited to adapter methods.
Existing routing and disposal cases remain intact.
Updated the Vim README. The pinned ~/Code/human-learning checkout is absent;
only this repository and its installed Vim dependency were read. No reference
repository or Obsidian code, CSS or assets were modified or copied.

Validation follows the owner's targeted scope: no pnpm check, repository-wide
ESLint, native suite, commit or push. Final check results are recorded below.

Final validation: `pnpm typecheck` and ESLint limited to the three changed
TypeScript files pass; `pnpm test` passes all **1,144** units. All **60** Chromium
cases pass with `pnpm exec playwright test -c test/browser/playwright.config.ts
tables-vim.spec.ts gutter-selection.spec.ts font-size.spec.ts --workers=1`.
Changed-file formatting and Git whitespace checks pass. Logs are
`/tmp/obsfix-p1r2-{typecheck,eslint,test,browser}.log`; failing-first insertion
coverage is `/tmp/obsfix-p1r2-browser-before.log`, and the corrected intermediate
motion-identity regression is `/tmp/obsfix-p1r2-browser-motion-identity.log`.
No forbidden checks, native suite, commit, push or publication were run.

## Vim Shift+4/6 input-source investigation — 2026-10-13 (working tree)

The owner requested browser reproduction, a fix and regression coverage, limited
checks to the affected behavior, and prohibited pnpm check, repository-wide lint
and commits. Inspected cell editing, word/document routing, projection, table
entry, Vim sequence routing and package keybindings. No binding captures plain
Shift+4/6. Existing disposable-vault Obsidian measurements and fresh Chromium
controls agree: ASCII `$` lands on the last cell character, `^` on its first
nonblank character, and `0` at its start. The same logical-line motions work in
ordinary paragraphs and wrapped CJK text.

The pinned Vim dependency converts non-ASCII single-character keys through the
last character of their physical code, making Shift+4 `￥`/`¥` a count `4`. Chinese
`……`/`…` is unbound, and `Process` is deferred to text input. Before the fix,
all nine non-ASCII end-motion cases failed in prose, wrapped CJK and cells while
three ASCII controls passed; three independent non-ASCII first-nonblank cases
failed while their ASCII control passed. Playwright's Shift+4 notation itself
sends key `4`, so the trusted ASCII controls use Shift+$ / Shift+^; Chinese cases
explicitly replay the reported key/code and Process/229/composing event shapes.
This reproduces the event-handling defect, not an actual macOS input-source
session.

The Vim plugin now includes a shared, view-owned keyboard adapter in both note
and cell extensions. It translates only the reported shifted Digit4/Digit6
variants in normal mode, before composition filtering, and redelivers a regular
command key through the existing dispatcher. Counts, operators, mappings and
macro recording/replay remain native. ASCII input, other physical keys,
modifier shortcuts, insert/visual mode and literal-character arguments retain
their existing routing. A composition-start guard covers the interval before
its first edit; prompt exclusion checks for an input so macro-recording
notifications do not suppress commands. Two new guard regressions exposed those
initial implementation mistakes and pass after correction. No table motion or
projection behavior needed changing.

Added 25 key-policy units and 22 owner-requested Chromium regressions, plus the
Vim README and macOS manual acceptance scenario. The prescribed
~/Code/human-learning checkout is absent; only this repository, its recorded
behavior measurements and installed dependencies were read. No reference
repository or proprietary code, CSS or assets were modified or copied.

Final targeted validation: ESLint on the four changed TypeScript files,
webview-plugin and test TypeScript projects, all 65 related units, changed-file
Prettier and Git whitespace checks pass. The sequential final Chromium run
passes all 71 cases (22 new line-key regressions, 40 existing tables-vim and nine
existing vim-block-motion cases): `pnpm exec playwright test -c
test/browser/playwright.config.ts vim-line-keys.spec.ts tables-vim.spec.ts
vim-block-motion.spec.ts --workers=1`. Unit validation used `pnpm exec tsx --test`
with keyboard.test.ts, motion.test.ts, word-navigation.test.ts,
navigation.test.ts and test/unit/vim-key-routing.test.ts only. Logs are
`/tmp/vimdollar-{unit,browser-after,typecheck,eslint}.log`; failing-first evidence
is `/tmp/vimdollar-browser-before.log` and `/tmp/vimdollar-caret-before.log`.
No pnpm check, repository-wide lint, full unit/browser/native suite, commit,
push or publication was run. Real macOS input-source acceptance remains manual.

## Markdown Outline title actions and Follow Cursor — 2026-10-14

Previous mechanism: the `outline` window plugin supplied a custom Explorer
TreeView (`markdownWorkbench.outline`, **Markdown Outline**) for the active
Markdown Workbench panel. It read text through `vaults.text`, nested parsed
headings by level and refreshed after editor/document events with a 300 ms
debounce. Selection notifications captured the sorted selection start and
unconditionally revealed its preceding heading when the view was visible.
Items navigated through `vaults.open` at their original-source offsets. There
were no title actions or follow preference; native Outline used VS Code's
built-in Markdown support.

Delivered: the tree opts into VS Code's native Collapse All action. Expand All
reveals every heading in parent-first order, including all six Markdown heading
levels, without selecting or focusing items. The overflow menu has mutually
exclusive enable/disable Follow Cursor commands, controlled by
`markdownWorkbench.outline.followCursor`. The setting of the same name is
resource-scoped, defaults to true and persists through the existing settings
adapter. Public command contributions do not expose native checked state, so
the enabled variant uses the visible title **✓ Follow Cursor** and the disabled
variant **Follow Cursor**.

Following reveals and selects without focusing when the cursor, current panel,
document or view visibility changes. A small schema-validated `captureCursor`
RPC returns the active selection end and synchronization version, with table
positions projected into the outer document. The tree reads authoritative
TextDocument text and maps LF editor offsets to untouched CRLF source offsets.
Panel identity, document/synchronization versions and request generations reject
obsolete replies, including two panels of the same note. Plugin-owned cleanup
cancels timers, disposes registrations and clears its context key using a
captured workbench service after services are withdrawn. Heading clicks retain
their navigation behavior with following either on or off. The optional
DocumentSymbolProvider was not added; native Markdown support remains in use.

Files changed:

- `src/plugins/outline/{host,manifest,actions,commands,tree,view}.ts` and
  `src/plugins/outline/README.md`.
- `src/plugins/editor/{protocol,webview}.ts` and `src/plugins/editor/README.md`.
- `src/host/views.ts`, `src/shared/{runtime,manifest}.ts`,
  `scripts/generate-contributions.ts` and generated `package.json`.
- `test/unit/outline/{fixture,host.test,tree.test}.ts`,
  `test/unit/contributions.test.ts` and `test/unit/views/fakes.ts`.
- `docs/MANUAL_TEST_PLAN.md` and this phase record.

Validation, limited to the owner's requested scope and run sequentially:

- `timeout 180s pnpm typecheck`: all seven TypeScript projects pass.
- `timeout 180s pnpm exec eslint --max-warnings=0 <17 changed TypeScript files>`:
  passes with no errors or warnings.
- `timeout 120s pnpm exec tsx --test` with
  `test/unit/outline/{headings,tree,host}.test.ts`,
  `test/unit/ported/outline.test.ts`, `test/unit/contributions.test.ts`,
  `test/unit/plugins/capabilities.test.ts`, `test/unit/views/views.test.ts`,
  `test/unit/tags/view.test.ts` and `test/unit/editor/bootstrap.test.ts`:
  **39/39 pass**.
- `timeout 60s pnpm exec tsx --test --test-name-pattern='outline'
test/unit/features/leave-no-trace.test.ts`: **1/1 selected test passes**,
  36 unrelated tests skipped.

Logs: `/tmp/outline-mw-{typecheck,eslint,unit,lifecycle}.log`. Changed code was
formatted and contributions regenerated, with generator consistency covered by
the targeted unit run. Dependencies were installed from the offline pnpm cache
without scripts or lockfile changes. No pnpm check, repository-wide ESLint,
full unit suite, browser/native suite, push or publication was run. Manual
scenarios cover expansion, persistent toggles, panel switches and active ends.
The pinned `~/Code/human-learning` checkout is absent; no reference repository
or proprietary code, CSS or assets were modified or copied.

## Vault graph and read-only Sources — 2026-10-14

Ships the approved OKF slices in one change. The window plugin `okfCore`
provides `okf` and registers a vault link policy; the vault never imports it.
Inside a bundle, `/…` is bundle-root relative and `./` / `../` are relative to
the source file. An explicit miss stays unresolved. Wikilinks and notes outside
a bundle keep the existing vault rules. Renames use the same policy when it
supplies link text. Open panels share a facade, so stopping `okfCore` does not
restart the editor. `properties` provides `propertyRenderers`. `sourcesProperty`
draws stacked read-only Sources rows and opens only `http`/`https` or an
in-policy workspace file from the row's own document. `command:`, `javascript:`
and `data:` are not links. Nothing is fetched. `graph` is a document-independent
panel (`markdownWorkbench.graph`) using graphology and Sigma in their own
bundles. It draws one chosen OKF bundle, directed aggregated body links and
embeds, local and global modes, and refuses graphs over 2000 notes, 20000
edges or 1.5 MB. The layout worker stops while the panel is hidden and when
the panel is disposed.

Sources writes, sources-derivation edges, trust badges, 3D and saved layouts
are not in this change.

Validation: `pnpm format:check`, `pnpm lint`, `pnpm typecheck` (seven projects),
`pnpm test` (1225 unit tests), `pnpm contributions --check` and a production
`pnpm build` pass. `THIRD_PARTY_NOTICES.md` was regenerated from that build.
Chromium `properties-parity` and `properties-caret` pass (11 tests). The rest
of the browser suite and the native VS Code suite were not re-run.

## Review fixes for the vault graph and Sources — 2026-10-14

Corrects seven resolution and presentation bugs from the review of that
change. A vault-root bundle (`""`) is stored and removed like any other root.
Markdown and wikilink intent is stored with each indexed link and passed to
the policy; an extension no longer decides which rules apply. A Markdown link
that misses does not open a conflicting vault-root file, and navigation does
not fall through after that miss. A move into another bundle rewrites Markdown
as an explicit source-relative path that resolves again. The properties sheet
paints `propertyRenderers` on the first mount and rebuilds when they change.
Sources treats parent-relative resources as clickable and lets the host check
containment. A `#fragment` is removed before the file lookup; a heading or
block fragment still opens at its offset. The graph layout worker is fetched
from the extension and started from a `blob:` URL, then terminated and revoked
on dispose.

Filter positions are still dropped when a filter hides a node, and this change
does not add browser or native coverage for the Sources mount or the worker.

## ChatGPT Pro r2 remaining blockers — 2026-10-15

Resource loading now carries Markdown versus wikilink syntax so a Markdown
image inside an OKF bundle resolves source-relative. Unclaimed Markdown links
outside OKF fall through to source-relative navigation instead of wikilink
index lookup. Sources `#page=` / `#viewrect` fragments are forwarded through
`vaults.open` to the native viewer.

## ChatGPT Pro r3 remaining blockers — 2026-10-15

Sources opens authorize the owning document (known source note) and contain
the target via `authorizeTarget`, so a PDF such as `/raw/paper.pdf#page=3` no
longer fails the note-source allowlist. Embed "Open image file" passes each
resource element's `data-wiki` intent into `links/open`, so a Markdown image
opens the Markdown-resolved sibling rather than the wikilink vault-root twin.

## Phase record — mouse selection scroll + Mermaid UI (15 October 2026)

Live Preview mouse drags near tall blocks (images, Mermaid, ASCII fences) jumped
the viewport. Root causes verified in code:

1. `editOnClick` ran on **mousedown** with `scrollIntoView: true` and
   `preventDefault`, so clicking/dragging a rendered Mermaid/math/code widget
   scrolled to the fence start and blocked selection.
2. A `mousemove` with a transient `buttons === 0` (common on remote desktop
   during fast drags) thawed the pointer reveal freeze mid-gesture, so Live
   Preview reflowed under the live selection and heights jumped.
3. Block/inline/code-source decorations still rebuilt on every selection tick
   while the freeze was active, thrashing widget DOM needlessly.

Fix: defer click-to-edit until a non-drag mouseup without forced scroll; let
CodeMirror handle mouse events through block widgets (buttons excluded);
debounce buttons-up release by 50ms; skip decoration rebuilds while
`isPointerSelecting`. Mermaid Copy/Edit share one row (`top: 10px`, aligned
sizes); SVG labels opt into `user-select: text`.

Files: `src/webview/ui/{pointer-selection,markdown-widget}.ts`,
`src/plugins/livePreview/{blocks,inline}.ts`,
`src/plugins/codeBlocks/{code-source.ts,codeBlocks.css}`,
`src/plugins/diagrams/diagrams.css`, `src/webview/styles/markdown.css`,
`test/unit/webview/{pointer-selection,selection}.test.ts`.

Validation: eslint on changed files; `tsx --test` pointer-selection + selection
unit tests (7/7); `tsc` for webview, plugins webview, and test projects.

## Review fixes for mouse selection / Mermaid widgets — 2026-10-15

Addresses two P2 findings from the ChatGPT Pro review of PR #46:

1. `ignoreEvent` no longer uses unbounded `target.closest(interactive)` (which
   matched the outer `.cm-content[contenteditable]`). Ownership is bounded to
   `.hybrid-block`; `selectionchange` stays with the widget so native Mermaid
   SVG label selection is not remapped; SVG `<text>` / `<tspan>` keep native
   mouse handling while blank diagram area still goes to CodeMirror.
2. Click-to-edit uses a full gesture lifecycle: drag latches once the threshold
   is crossed (even if the pointer returns), document-level mouseup only commits
   when the matching press ends over the widget, and blur / pointercancel /
   outside release clear the pending press without editing.

Files: `src/webview/ui/markdown-widget.ts`,
`test/unit/webview/markdown-widget.test.ts`.

## Pointer freeze skips native Mermaid label selection — 2026-10-15

Addresses the remaining ChatGPT Pro P2 on PR #46 after the ignoreEvent /
click-to-edit round:

1. `pointerSelectionTracking` no longer freezes on primary mousedown over
   Mermaid SVG `<text>` / `<tspan>`. Thaw was dispatching a transaction that
   ran CodeMirror `updateSelection()` and cleared the browser's native label
   selection. Ordinary Live Preview drags still freeze so tall blocks do not
   reflow mid-selection.
2. Thaw is deferred with `setTimeout(0)` instead of `queueMicrotask`, so a
   `pointerup`-first gesture cannot reveal/destroy the widget before
   click-to-edit's `mouseup`.

Files: `src/webview/ui/{pointer-selection,markdown-widget}.ts`,
`test/unit/webview/pointer-selection.test.ts`.

## Wide-table mouse selection scrolls horizontally — 2026-10-15

Rectangular cell selection and handle drags on a wide Live Preview table did
not extend rightward past the visible columns. `EdgeScroll` was wired to the
note `scrollDOM`, but wide tables keep horizontal overflow on `.table-scroll`
(`overflow-x: auto`; the note does not widen). Dragging near the table's right
edge therefore never auto-scrolled, so `cellAtPoint` kept resolving to the
last on-screen column.

Fix: `EdgeScroll` accepts an optional horizontal viewport (defaults to the
vertical one). Table selection and handles pass `grid.scroll` for X and the
note scroller for Y. Properties order is unchanged (one viewport for both).

Files: `src/webview/ui/edge-scroll.ts`,
`src/plugins/tables/{grid,selection,selection-drag,handles,controller}.ts`,
`test/unit/webview/edge-scroll.test.ts`, `test/unit/tables/hit-test.test.ts`.

## Pointer release timers scoped to gesture generation — 2026-10-15

Addresses the remaining ChatGPT Pro P2 on PR #46 (r3): release timers could
outlive their gesture and thaw a newly held drag.

1. `onGestureEnd` only arms the buttons-up debounce while `isActive()` is true
   (pointer freeze present), so idle hover cannot schedule a release that fires
   after a later press. `cancelPending()` lets a new primary press drop any
   in-flight buttons-up timer from a prior gesture.
2. Each editor-selection press bumps a gesture generation, clears deferred thaw,
   and re-establishes the frozen selection. Deferred thaw callbacks no-op when
   their captured generation is stale, so release → new press before `setTimeout(0)`
   cannot clear the second freeze. Native Mermaid SVG label bypass is unchanged.

Files: `src/webview/ui/pointer-selection.ts`,
`test/unit/webview/pointer-selection.test.ts`.

## Sources resource path decoding — 2026-10-15

`workspaceTarget` now splits the fragment with `splitLinktext`, applies
`decodeLinkPath` to the path segment only, then joins the vault path. That
matches Markdown link decoding so percent-encoded Chinese (and other) Sources
`resource` values hit the Unicode vault index.

Unit coverage: encoded Chinese relative paths, already-decoded Unicode,
fragment preservation, unchanged HTTP(S) URLs, and malformed percent escapes
that must not throw.

Validation: `pnpm exec tsx --test test/unit/okf/authorize.test.ts` — 11 pass.

## Selected table rows keep vertical wheel scrolling — 2026-10-15

Static diagnosis: selecting a row focuses the persistent `.hybrid-table`
widget. Its `.table-scroll` wrapper uses `overflow-x: auto`, which also
computes vertical overflow to `auto`, creating a nested scrollport. Idle wheel
input over the table depended entirely on Chromium's native scroll chaining;
there was no vertical wheel handoff to the note. `TableWidget.ignoreEvent()`
keeps widget input out of CodeMirror's handlers, and EdgeScroll owns active
pointer drags only. No table wheel handler was cancelling input. The reported
trap is consistent with wheel input remaining in that nested scrollport after
grid focus. DOM reproduction could not be completed in this sandbox (below).

The table controller now owns a non-passive wheel listener through its abort
signal. `wheel-scroll.ts` forwards predominantly vertical input to the owning
note scroller, normalizing pixels, lines and pages using note geometry. It
only cancels the nested default when the note can scroll. Horizontal and
Shift-wheel gestures, zoom modifiers, handled/noncancelable events and native
chaining at note boundaries retain their defaults. Selection, focus, cell
projection, horizontal overflow CSS and pointer/handle EdgeScroll are unchanged.

Coverage: seven unit tests exercise both directions, fractional trackpad input,
delta units, horizontal jitter, horizontal/Shift-wheel gestures, zoom/handled
events and note limits. The owner-authorized browser regression exercises real
wheel input with a selected row in a wide, tall table, with Vim on and off,
checking both axes, Shift-wheel, retained selection/focus and unchanged text.
The Tables manual plan also covers columns, rectangles, cell editing and edge
drags. README file/flow documentation is updated. All fixtures are synthetic;
the configured `~/Code/human-learning` source checkout is absent here.

Validation:

- `node --import tsx --test src/plugins/tables/wheel-scroll.test.ts`: 7/7 pass.
- `pnpm typecheck` and Prettier on the touched files: pass.
- `xvfb-run -a pnpm exec playwright test -c test/browser/playwright.config.ts
test/browser/tables-scroll.spec.ts --workers=1`: 2/2 pass (vim on/off). The
  browser fixture reveals the table into the CodeMirror viewport before querying
  cells so the widget mounts.

## Hand-editable Properties (nested + Sources) — 2026-10-15

Every frontmatter value is editable in the Properties sheet. Scalars and scalar
lists keep their existing controls. Nested maps and list-of-maps (including
`generated` and `sources`) edit as YAML drafts that write back through
`propertyChanges` / `set`. The Sources custom renderer still draws open links
above that draft; the Copy id control is removed (id is selectable text).

Review follow-ups: YAML draft flush/focus include `textarea`; empty `sources: []`
keeps the custom renderer + YAML draft; `yamlValue` sets `aliasDuplicateObjects:
false`; string scalars keep YAML's needed quotes (e.g. ids like `"01"`); replacing an
anchored value (including descendant anchors) strips `&anchor` and inlines the
document-resolved prior value at aliases that `resolve()` to those nodes.
Structured merge uses the same alias-safe set path. YAML drafts bind to the
frontmatter bytes and property value at field bind time: invalid YAML and
concurrent property/header changes reject without writing. Idle fields refresh conflict baselines on focus. Merge drops overlapping alias-preservation spans when the paste also replaces those aliases. Verification uses cycle-safe equality.

Validation: unit tests for Sources markup (no Copy id), sheet HTML YAML drafts
(including empty Sources + custom), `propertyYamlInput`, set round-trips for
`generated` / `sources`, invalid YAML rejection, concurrent draft conflicts,
quoted ids, and alias-safe nested/reused/descendant sets. `pnpm check` green.

## Codex r12 Properties review fixes — 2026-10-15

Explicit row Copy/Cut clears the DOM text selection before requesting the copy
event, so menu cuts write the complete YAML and structured property payload
before removal. Native copying of selected Sources ids and other row text keeps
its existing bypass. Alias materialization now uses flow YAML with JSON-quoted
strings, preserving `.nan`, `.inf` and `-.inf` even inside collections without
introducing multiline inserts or anchors. Anchor targets are indexed by node in
a Map; each external alias resolves once before lookup, including reused anchor
names.

Nine new unit regressions cover row Copy/Cut with selected id text, native
Copy/Cut, the three non-finite scalars during structured paste, nested aliased
collections with multiline strings, and one resolution per alias across many
targets. Existing minimal YAML edits, unrelated comments/keys, invalid drafts
and field conflict tests remain passing.

Validation: Prettier, ESLint, all seven TypeScript projects and contributions
check pass. Direct `node --import tsx <test-file>` runs pass 121 tests across 25
Properties/YAML/Sources files (including ported property editing/order tests).
A 7,579-byte header with 200 descendant anchors and 200 external aliases took
109.04 ms in `propertyChanges`; all 201 edits and every mirror value were checked.

Focused Properties/YAML/Sources unit tests pass (109). Broader `pnpm check`
may hit sandbox `tsx` IPC `EPERM` in some environments; use
`node --import tsx --test …` as the fallback. Browser/native suites not re-run
for this review fix.

## PR #49 GPT-5.6 review blockers — lossless YAML, 2026-10-15

Nested YAML drafts now use the property's AST source range, with only outer
indentation removed. The sheet passes that raw text through `PropertyField`,
the editor adapter and `propertyChanges`; parsing validates the draft and its
decoded projection, while the write uses the draft text. Comments from the
original subtree and comments typed in the draft survive, along with scalar
quoting, supported scalar tags, exact integer text, block-scalar newlines and
CRLF. Source replacements retain unrelated frontmatter bytes and compose with
alias preservation and displayed ordering in one transaction.

Alias preservation reparses the original body with `intAsBigInt`, avoiding an
already-rounded Number in the caller's AST. Materialized collections retain
large integers and nested aliases as well as `.nan`, `.inf`, `-.inf` and negative
zero. Original anchor nodes remain the lookup keys, so reused anchor names and
one resolution per external alias retain their existing behavior.

AST tag checks reject non-round-trip tagged collections before JS conversion,
including `!!pairs` (also empty pairs), `!!map`, `!!set` and tagged timestamps,
including through aliases. These values remain display-only and the set path
rejects attempts to strip their tags. Standalone draft validation and existing
recursive-alias / colliding-key guards remain in place.

B2's field value snapshot and raw-header transaction baseline are unchanged.
New units exercise the actual field-to-editor raw-text path, same-property and
comment-only concurrent changes, save-flush rejection, body-only changes and
combined displayed ordering. The Properties README and manual plan describe
the lossless draft behavior and display-only limits. No browser/native tests
were added, and the pinned source checkout remains unavailable and untouched.

Validation:

- Formatting, repository-wide ESLint and all seven TypeScript projects pass.
- Sequential direct `node --import tsx <test-file>` runs pass **134/134 tests
  across 23 Properties/YAML/Sources files**, including **43 YAML edit tests**
  and the existing NaN/Inf, reused-anchor, descendant-anchor and alias-resolution
  units. The B2 conflict regressions pass.
- The full direct unit fallback runs 1,386 tests in 271 files: 1,367 pass and
  19 fail in four unchanged subprocess-based test files. `protect-perf` child
  probes return empty output; `gitInline` child probes time out; the Git cache
  assertion in `gitDiffEditor/images` fails with `spawnSync git EPERM`; the
  `layers` child compiler probes return empty output. Their tests and source
  modules are unchanged by this patch.
- `node --import tsx scripts/generate-contributions.ts --check` passes.
  Production builds and native VSIX packaging pass.
- `xvfb-run -a pnpm check:full` reaches the unit runner after successful
  formatting/lint/types, then stops because `tsx` cannot create its IPC socket
  (`listen EPERM /tmp/tsx-1000/...pipe`). The direct unit runs above are the
  documented fallback; the full check is not green in this sandbox.
- Existing Chromium suite attempted separately: all 272 tests fail to launch
  Chromium before assertions (`sandbox_host_linux.cc`, `shutdown: Operation
not permitted`). Existing native suite attempted sequentially on a private
  Xvfb display with the cached VS Code binary and its isolated `/tmp` profile:
  VSIX packaging succeeds, then setup cannot bind `127.0.0.1` (`listen EPERM`),
  before launching the test window. Neither suite is reported as passing.

Logs: `/tmp/pr49-{properties-direct,all-units-direct,check-full,typecheck,
contributions,browser,native}.log`. The full pre-push check remains required in
an environment that permits IPC, browser startup and loopback listeners.

Commit/push blocked: `git add` cannot create this worktree's `index.lock`
because its shared Git metadata is mounted read-only. Per the owner's run
instruction, the complete patch remains in this checkout, without stashing or
an alternate remote. HEAD remains `629e2a08c7484b5eba874c11ec4208badef5b428`;
the parent must commit and push `fix/sources-editable` to update PR #49. No
commit, push or merge occurred.

## PR #57 cursorBridge B1/B2 review fixes — 2026-10-15

Delivered: reclaim releases a handoff lease only when no native text tab for
the URI remains across all tab groups. Same-URI Workbench tab activation and
closure events cannot release it, and queued reclaim still honors it. Cursor
command discovery runs before handoff. The host adapter exposes live document
versions and selections and compares the mirrored native editor's identity to
the active TextEditor. A pure synchronous confirmation checks that identity,
URI, version, selected text and range again immediately before Cursor invocation.
Failed validation and exceptions during handoff release the lease; successful
command completion keeps it for the native session. Dirty buffers need no save.

Coverage: unit regressions cover sibling tab events, the last text tab closing
or switching to Markdown, text tabs in different groups, queued reclaim,
command-discovery ordering, changes after handoff validation, live host adapter
state and lease cleanup after failures/exceptions. No browser/native cases were
added.

Validation: focused handoff/reclaim unit tests
(`test/unit/cursor-bridge/handoff.test.ts`, `host.test.ts`,
`test/unit/editor/reclaim.test.ts`, `handoff-host.test.ts`) pass 56/56.
Live Cursor Edit/Accept/Reject remains an owner manual check.

## Mermaid stays rendered until explicit edit — 2026-10-15

Rendered Mermaid (and other `MarkdownBlock` widgets) collapsed to raw
` ```mermaid ` source when the pointer interacted with blank diagram area
without an intentional Edit / click-to-edit commit.

Root cause: PR #46 set `ignoreEvent` to hand blank-area mousedown to CodeMirror
so selection drags could cross tall widgets. CM then placed the caret inside the
replace range; Live Preview `editing: "reveal"` showed source. A press that
ended outside the widget still left that caret, so click-away looked like a
collapse. CM's `MouseSelection` already listens on the document for move/up, so
drags that start outside do not need blank-area mousedown.

Fix: blank hybrid-block area keeps events again (with controls and Mermaid SVG
labels). Reveal still happens via click-to-edit mouseup, the Edit button, or a
caret that truly enters the fence. Copy/Edit alignment and SVG `user-select`
from PR #46 are unchanged.

Files: `src/webview/ui/markdown-widget.ts`,
`test/unit/webview/markdown-widget.test.ts`.

Validation: `pnpm exec tsx --test` markdown-widget + pointer-selection +
selection unit tests.

## PR #57 cursorBridge B1 pending-handoff clear race (r3) — 2026-10-15

Delivered: each handoff acquires a distinct pending lease token before warming.
Native editor confirmation promotes that token to an established session;
failure releases only its own token, including the caller's final synchronous
confirmation failure. Last-native-tab cleanup clears established tokens only,
so overlapping handoffs still warming or opening text continue to suppress
reclaim. Released or cleared tokens cannot affect a later retry. B2 command
discovery ordering and synchronous confirmation immediately before Cursor
invocation are unchanged; no B3 behavior changed.

Coverage: pure regressions pause handoff B in warm, clear A's established
session, then check reclaim suppression and B's success promotion or failure
release. Lease tests cover overlapping owners, repeated clear, stale tokens and
URI isolation. The host regression fires the last-native-tab close event while
B is pending and verifies both fresh and queued reclaim stay suppressed, then
checks that B's promoted session ends with its text tab. Existing sibling/custom
tab, cross-group, failed-retry and B2 tests remain. New coverage is unit only.

Validation: focused reclaim/handoff/host tests (`test/unit/editor/reclaim.test.ts`,
`handoff-host.test.ts`, `test/unit/cursor-bridge/handoff.test.ts`, `host.test.ts`)
pass 67/67. The two pure race cases failed before the fix and pass after it.
The full pre-push `xvfb-run -a pnpm check:full` was run. Formatting, lint and
all typecheck projects pass. Unit tests pass 1,393/1,394; the existing package
contributions test fails because the two Cursor command categories in
`package.json` say `Markdown Workbench` while the generator expects
`Markdown Workshop`. The package, generator and manifests are unchanged from
the starting HEAD; those two generated labels are outside this B1 fix.

Browser and native suites were then run separately, sequentially, on private
displays with the harness's isolated native profile:

- `xvfb-run -a pnpm test:browser`: 275/276 pass. The unchanged
  `Chinese punctuation: cell-local end, first nonblank and start` case in
  `test/browser/vim-line-keys.spec.ts` captures table source before its pending
  edit reaches the host, then compares against the later serialized table.
  It failed an isolated retry and passed 1/3 focused repeats. A temporary
  archive of the starting HEAD passed 4/4 focused runs; the browser harness
  bundles are identical after normalizing dependency paths and source comments.
  This is an intermittent synchronization assertion, with no browser or table
  code changed here.
- `xvfb-run -a pnpm test:vscode` (Code 1.142.0): the first 10 cases pass, then
  native focus checks fail. The run was interrupted after repeated focus
  failures and retried on a fresh private display with a window manager and
  disposable configuration. That full retry passes 3/23; the renderer crashes
  in `font-stack.spec.ts` and later cases report no live workbench page.
  Native validation remains incomplete in this environment; no native tests
  or harness code were changed.

New test names: `pending handoff survives session clear during warm until
success` / `failure`; `pending handoff survives the last text tab closing and
suppresses queued reclaim`; `session clear preserves pending tokens until they
are promoted`; `failed pending tokens release only themselves after session
clear`; `released and cleared tokens cannot revive sessions or release newer
owners`; `clearing one URI leaves other pending and established owners alone`.
The existing suppression and overlap tests now use per-handoff tokens, and the
failed-retry test also checks that no pending token remains after session clear.

## Git diff VS Code UX — 2026-10-15

Delivered: one semantic snapshot and hunk model for the change bars, inline
changes, and the rendered diff. The gutter peek is a raw unified diff, including
pure additions; Live Preview outside the peek stays rendered. Stage and Revert
go through a per-file mutation gate that requires the exact hunk and a matching
`sourceState`. A worktree comparison without `worktreeBytes` aborts both Stage
and Revert. There is no hunk-scoped stage API, so Stage stays disabled and never
falls through to whole-file `git.stage` or save-then-stage. A dirty buffer is
not saved or reclassified as disk in order to stage. Inline changes open that
peek from a Show Diff control; a text selection, link, or checkbox keeps its own
action. `gitInline` stays off by default. Open Full Diff uses the peek's
base → target sides, and `gitDiffEditor.diffEditor` still offers `native` and
`rendered`.

A bar mapped through a later edit still resolves the snapshot hunk by baseline
line and text, so Revert and Restore keep working. The click's snapshot is the
gate operand; the existing `resolveHunk` check still refuses a change that has
disappeared or grown. Nearest rematch is display-only.

Checks: `pnpm check` (1,476 unit tests passed, contributions check passed).
Git change-bar and inline Chromium specs 18/18. The full Chromium suite was
271/276: the five failures are pixel baselines and one previously recorded
intermittent table assertion (`font-size`, `stable-blocks`, `gutter-selection`,
`vim-line-keys` Chinese punctuation). Peek and Show Diff rules are class-scoped
and those specs do not open a git peek. `pnpm test:vscode` was not run: this
sandbox has no cached VS Code binary, and earlier native runs here lost the
workbench window. The native specs that assert the new title arrow and the
disabled Stage button are updated.
Deviations from the approved plan: none of the locked decisions. Stage stays
disabled because the host git adapter stages a whole file. Shared hashing is a
pure SHA-256, not `node:crypto`, so `src/shared` stays free of Node APIs.
Known issues: the five Chromium failures above; native suite not executed here.
Progress in 0.1.55: the disabled Stage button and its dormant `stage` route were removed (chore/dead-code-0155). There is still no hunk-scoped stage API.
Progress since 0.1.56: the host adapter's whole-file `GitAccess.stage` and the git-diff `canStage` capability were removed (chore/cleanup-flakes-0156). Revert is the only mutation the gate runs. There is still no hunk-scoped stage API.

## Git diff review fixes — 2026-10-15

A nearest peek rematch moves the display anchor and keeps the disappeared hunk's
ref, so Revert stays disabled and the gate aborts instead of editing the
neighbor. The same change payload (original range plus the non-context delete and add
lines) keeps its mutation ref when only context lines change its hunk id, so
an edit above a peeked hunk still reverts that hunk. A changed or grown added
payload does not: rematch keeps the stale ref, and a click that republishes
before the debounce does not mint a ref from the baseline alone. Production Revert reads the live
document version and baseline at gate time and applies the validated snapshot
hunk. An edit after the click and before execute changes that version and makes
no edit. Show Diff opens at the mapped decoration, not the snapshot anchor from
before the edit.

## Obsidian compatibility phase 1 — 15 October 2026

Adds the host-only `obsidianCompat` feature and scoped registry API. Pro B1–B4
are incorporated: aliases wire identity/unknown JSON preservation, last-good
reads and serialized conflict-checked writes; document/language-scoped full
inspect precedence; a separately configured contained profile folder; and
vault-keyed caches, watchers and async writes. Eight ranked app policies feed
the existing editor, index and commands through an in-memory provider, without
VS Code settings writes. Properties preference storage remains unchanged.

Unit tests and synthetic `.obsidian` fixtures cover the blockers and lifecycle;
the plugin README, design and manual acceptance plan describe the contract.
Plan 01 was updated at `/workspace/plans/pro-batch-2026-10-15/01-obsidian-compat.md`.
The pinned `~/Code/human-learning` checkout is absent; no reference source or
proprietary code/assets were copied. Work is isolated in
`/tmp/mdwb-obsidian-compat` because another task switched the shared checkout.
Validation results are recorded below before commit.

## PR #55 — Fail closed on Obsidian property-type writes, 15 October 2026

The final content comparison in `ContainedConfigFiles.writeTypes` could be
followed by an external Obsidian write before `writeText`, losing that writer's
unknown entries. The host's file API has no atomic conditional replacement;
moving a temporary file after another comparison leaves the same race. The
adapter now rejects all property-type edits as read-only before any filesystem
mutation, including directory creation, and the manifest no longer declares
file-write capability. The registry I/O contract explicitly
requires atomic replacement of the expected source or rejection without writing.
Reads, last-good snapshots, watchers, explicit VS Code setting precedence,
in-memory app policies and per-vault/profile isolation remain available. The
existing properties UI still uses its separate preference storage.

Unit coverage models A passing the final comparison, external B arriving before
the attempted mutation, and the A-derived edit rejecting with B preserved. It
also checks missing files/folders remain absent, deletion attempts retain the
snapshot, rejected edits leave the queue/watchers usable, and independent vault
work remains scoped during asynchronous reads. The generic registry tests use
an in-memory conditional writer and cover rejection without accepting a proposed
snapshot. README, service documentation, design and manual acceptance describe
the read-only fallback. No source tests were ported; the configured
`~/Code/human-learning` checkout is absent in this environment.

Validation: pending the required sequential local checks before commit/push.

## Outline Go to Heading (PR #45 review) — 2026-10-16

CustomTextEditorProvider webviews are not native Outline / Go to Symbol hosts
in the supported VS Code baseline, so the DocumentSymbolProvider registration
was removed. Workshop uses Markdown Outline and **Go to Heading…**
(Ctrl+Shift+O / Cmd+Shift+O) via the host Quick Pick adapter. Toggle Markdown
Outline uses the view's `.removeView` / `.focus` commands. The window plugin
publishes `markdownWorkshop.plugin.outline` for editor-scoped shortcuts;
Toggle uses `scope: "workbench"` config gating like Quick Switcher.

## Review fixes: macOS context menu and focus-scoped shortcuts — 2026-10-13

The owner reported that a two-finger click on macOS (VS Code and Cursor)
does not offer the selection items of the editor's context menu. VS Code
builds the webview menu from the clicked element's `data-vscode-context`,
read synchronously in the `contextmenu` event, but evaluates the items' `when`
against `markdownWorkshop.hasSelection`, which the webview reports through
the extension host to the workbench. On macOS, Chromium selects the word under
the pointer on a secondary click outside a selection
(`SelectionController::SendContextMenuEvent`) just before dispatching
`contextmenu`; CodeMirror reads that selection back on the next
`selectionchange`, so the menu always opened with the previous state. The
editor element now stamps `markdownWorkshop.hasSelection` into its own
`data-vscode-context` in a `contextmenu` listener, from the browser's selection
when it lies in the content and from CodeMirror's otherwise; VS Code's
per-menu overlay shadows the global key. The listener is a plain one on the
editor element (CodeMirror's handlers skip widgets) and the attribute is not
on the content element, whose attributes CodeMirror observes and restores.
`menu-context.test.ts` covers the decision; the macOS gesture is manual
scenario copyLinkForAgent 4, as Linux Chromium does not select on right-click.

Reviewing the keybindings showed a second defect: every note keybinding was
scoped by `activeCustomEditorId` alone, which VS Code keeps while focus is in
the Explorer, a chat input or a panel, and an extension binding outranks a
built-in one for the same key. With a note open, Mod+B in the Explorer bolded
the word at the note's caret (`runFeatureCommand` targets the active panel)
instead of toggling the sidebar, Mod+K swallowed every Mod+K chord, and in
Cursor Mod+I/Mod+K no longer reached its chat. The webview now reports its
window focus (`focus-report.ts`), the host keeps `markdownWorkshop.editorFocus`
for the active panel through the per-panel key helper that
`markdownWorkshop.hasSelection` now shares, and the generator ANDs that key
into every editor-scoped keybinding. Units cover the reporter and the generated
clauses; formatting scenario 3 and Vim scenario 2 cover the real workbench.

By owner decision, the editor's right-click menu keeps VS Code's own Cut, Copy
and Paste: the content no longer sets `preventDefaultContextMenuItems`, so
the menu starts with them as Obsidian's does (it already offered them outside
the content). They run the browser's clipboard commands in the webview, which
CodeMirror and `pasteHtml` handle as for the keyboard; table cells and
property chips keep their own menus. Editor scenario 7 covers it.

## PR #44 CodeSource freeze rebuild gate — 2026-10-15

Pointer and Vim visual freezes now suppress only selection-driven code-source
rebuilds. Viewport changes, syntax-tree changes and highlighter-ready effects
still rebuild decorations, so newly visible fences are decorated during visual
autoscroll. Composition still maps existing decorations and returns early.

Validation: 11 new unit tests pass for both freeze types, including viewport
changes with and without selection growth, syntax and ready updates, and
composition mapping. The original guard fails nine of those tests. Existing
code-block, visual-reveal, reveal-freeze, pointer-selection and selection units
pass. `pnpm check` passes format, lint and all typecheck projects, then hits the
sandbox's denied tsx IPC socket. Running units through Node's tsx loader passes
268/272 files; the four unrelated failures are subprocess/probe checks in diff,
Git images, Git inline and layer tests. Contributions checking and production
builds pass. Browser/native checks were attempted sequentially but blocked by
Chromium startup permissions, VS Code download DNS, and installed-editor setup.

## gitBlame Task 1 — Porcelain and shared types, 2026-10-15

Approved r5 Approach A implementation started on `feat/git-blame-current-line`.
Added shared snapshot/result/identity types and a porcelain parser. All-zero
SHA-1/SHA-256 OIDs alone mean uncommitted; boundary commits remain attributable.
TDD: module-missing red, then five parser cases green, including malformed input.
No source suites ported. The pinned human-learning checkout is absent on this
host; this feature is authored from the approved plan and local git patterns.
Native checks await clarification because their harness builds/installs a VSIX,
which the task explicitly prohibits.

## gitBlame Task 2 — GitAccess contract, 2026-10-15

Added required snapshot blame, identity and per-repository generation methods;
updated the typed gutter fake. TDD: the contract compile failed on absent API
members before the extension; its isolated compile now passes and all 20
contract/gutter cases pass. As approved in Task 2, NativeGitAccess implements
these methods in Task 3. Task 1 `pnpm check` passed 1,578 cases; the browser run
received SIGTERM after 222 passing cases with no assertion failure. The full
browser gate will be rerun after integration. No VSIX built or installed.

## gitBlame Task 3 — Native snapshot blame, 2026-10-15

Added a real stdin-capable Git runner with timeout, bounded stdout/stderr and
pipe-error handling. Dirty snapshots always use `--contents -` against HEAD;
clean callers can use the path-only route. NativeGitAccess rejects non-file or
outside-repository paths, soft-hides over-cap/failing blame, and caches identity
by repository generation. RepositoryWatch is the production binding shared by
all observers: one advance before fan-out, including open/close and enablement.
Watch subscriptions are released after the last observer/request exits.
TDD: module-missing red, then 16 native/parser cases green; the production
watcher helper proves mid-request stale and identical generations for two
subscribers. Full typecheck and scoped lint pass. No VSIX built or installed.

## gitBlame Task 4 — Validated host RPC, 2026-10-15

Added the quiet, default-on manifest and panel-bound blame/identity RPC. Changed
notifications carry required authoritative generation immediately; the host
only reads that counter. Contents use MAX_DIFF_CHARS in both schema and handler.
The local kernel has no `.int()` or schema-valued unions, so custom Schema
validators enforce safe integer/version and required blame on ok responses.
TDD: missing-module red followed by four host cases green, including real schema
over-cap rejection, handler defense, immediate notify and disposal. Scoped lint
and host plugin compilation pass. No VSIX built or installed.

## gitBlame Task 5 — Panel freshness controller, 2026-10-15

Added B2 epoch helpers, transaction-owned blame/version fields and a panel-local
controller with an injectable scheduler. Every invalidation clears immediately;
only re-request is debounced 150ms. URI and disable invalidate serial as well as
timers. Success/rejection share the current-request guard. A still-current
response may adopt host generation; intervening changed cannot be adopted over.
TDD: missing-module red, then all 11 state/controller cases green, including
late URI/disable ok, obsolete rejection preserving R2, same-line no-op, current
reject/over-cap soft-hide and startup/re-entry behind the host. Scoped lint and
webview plugin compilation pass. No VSIX built or installed.

## gitBlame Task 6 — EOL ghost and formatting, 2026-10-15

Added one non-block widget at the caret line end, using plain text, aria-hidden,
and no pointer/selection capture. Description foreground/muted styling stays
separate from diff tints, restores opacity under forced colors, and hides in
Source mode. Formatting covers You by email/name, English relative buckets,
first-line subjects capped at 48 graphemes plus ellipsis, and empty fallbacks.
Identity responses have their own latest/lifetime guard and redraw current
blame without another blame process. TDD: missing modules red; all 21 formatting,
widget and epoch cases pass; scoped lint and webview compilation pass. No VSIX
built or installed.

## gitBlame Task 7 — Catalog, settings and coexistence, 2026-10-15

Registered both halves, ordered EOL chrome after gitInline, generated the single
`markdownWorkshop.plugins.gitBlame.enabled` switch (default true), and documented
the plugin plus owner-run acceptance scenarios. TDD: absent catalog/order red,
then all 46 focused blame cases pass, including actual webview registration
with/without gutter and independent teardown. All 53 selected feature lifecycle,
order and contribution cases also pass. Full `pnpm typecheck`, `pnpm lint` and
`pnpm contributions` pass. On Node 20 the requested directory-form tsx command
finds zero tests; the verified run uses explicit `*.test.ts` globs. No source
suites ported and no VSIX built or installed. Full integration gate follows.

## gitBlame review fix — Path-only worktree attribution, 2026-10-15

A post-integration real-Git regression showed that the optional known-identical-
to-disk route returned committed attribution for a dirty worktree line because
it explicitly named HEAD. Removed that revision only for the path-only route,
so Git includes working-tree edits. The production snapshot route continues to
send stdin against HEAD. TDD: the new dirty-disk case failed with ok, now returns
uncommitted; all 47 focused cases pass. No VSIX built or installed.

## gitBlame integration checks — Inventory and Node events, 2026-10-15

The first final full check passed formatting/lint/typecheck but exposed two
integration failures: the setting lacked a parity inventory row, and the event
catalog audit interpreted literal Node EventEmitter events as kernel events.
Added parity/capability rows and a Node-process event helper in the runner fake;
the existing audit stays unchanged. All 58 focused blame/audit/settings cases
now pass. Native packaging remains prohibited by this task. An unpackaged test
harness option was prototyped and unit-checked but removed from the shared
checkout externally; it is not part of this branch. No VSIX built or installed.

## IDE context real host APIs and safe Codex attachment — 2026-10-15

Replaced MW and PDF's tab/diagnostic stubs with the same injectable VS Code
facade. It enumerates supported text/custom tabs, orders visible active tabs by
focused group, deduplicates URIs, maps canonical diagnostics and snapshots native
caret/language/dirty and workspace metadata. Panel selection stays authoritative.
Tab/diagnostic failures are isolated; gather also records a throwing tab API as a
bounded warning. All 13 shared IDE-context files, including `host-apis.ts`, are
byte-identical with PDF and pinned in both suites.

Codex now receives a file URI string on every attachment attempt. Drive and UNC
paths work independently of the test host's platform; native paths use
`node:url`. The file-URI helper lives beside each product's delivery code rather
than under shared, because the pure-layer compiler and linter prohibit Node
imports there. The two helpers are byte-identical. URI scrubbing now separates
fragments from queries, handles encoded secret keys and malformed encodings, and
escapes question marks in truncated tails so a second scrub cannot reinterpret a
fragment. Existing diagnostic redaction remains stable, including empty messages.

TDD reproduced missing adapter, fragment/query and Windows attachment failures
before the fixes. Unit coverage adds mixed/duplicate/unsupported tabs, failure
isolation, diagnostic mappings, native snapshots, URI encoding and scrub
idempotence. Requested focused suites: MW 62/62; PDF 49/49. Prettier was applied
to touched files. New adapter/helper code and changed host/gather/scrub pass scoped
lint. No source tests were ported; the pinned human-learning checkout is absent.

Broader checks are blocked by the starting branch: `xvfb-run -a pnpm check:full`
stops at 70 lint errors. An archive of starting commit `0404792` has 79 lint errors and the
same 16 pure-project TypeScript errors (optional fields, Buffer and
structuredClone). Host-project compilation confirms the new facade accepts real
VS Code types; the existing temp-FS/selection errors remain. The full existing
Chromium suite finishes 5/276 passing, with feature startup failing on an undefined
plugin (`reading 'inject'`). A focused unchanged browser case in the starting
archive reproduces the identical stack. No browser/native tests were added.
Native setup packages a VSIX, so it was excluded by the task's explicit no-VSIX
constraint. No cursorBridge code, PDF bridge defaults, VSIX, merge or Marketplace
publication is part of this phase. PDF check results and final pushed tips are
recorded in `/workspace/plans/chatgpt-ide-adapters-code/PR-STATUS.md`.

### Cordis Stage 1 — Blocking review fixes F1/F2, 2026-10-12

- Added canonical `late-drain-disable-success`, `late-drain-disable-error`,
  `late-drain-dispose-success`, and `late-drain-dispose-error` scenarios. Each
  introduces A during ordinary cleanup and B after cleanup begins waiting on A;
  both stop callers stay pending until B completes, including when B rejects.
- Added `transitive-provider-disable` with leaf/provider/consumer declaration
  order and an independently gated leaf inverse. Provider disable alone must
  start and join leaf cleanup while both backing services remain usable; these
  assertions run before fixture disposal. The original dependency/LIFO and
  cancellation cases remain.
- Synced all six shared files with the canonical suite and PDF snapshot. The
  matrix is now 23 scenarios. The Markdown native adapter passes all 23; the
  Cordis stub skips all 23 and still refuses activation in its smoke test.
  Markdown's existing `Fiber.dispose()` barrier is unchanged. No Stage 2 work,
  dependency installation, merge, push, or publication was performed.
- Verification (unrestricted local): focused conformance green (24 pass / 23
  Cordis skips); full `pnpm check` green (911 pass / 23 skip). Markdown runtime
  needed no code change for F1/F2; existing `Fiber.dispose()` barrier kept.
  Browser/native gates unchanged by this patch and not re-asserted here.

### Cordis Stage 1 — PR #17 main rebase and local readiness, 2026-10-16

- Rebased the five PR commits onto `origin/main` (`bbfea4f`), preserving both
  histories' implementation records when resolving the documentation conflict.
- Restored the Stage 1 skip-all Cordis stub, refusal smoke test and explicit
  per-scenario reasons. Removed the Cordis dependency, characterization adapter,
  expectation matrix and reference target. Kept all 23 lifecycle scenarios,
  timeout/abort/error-reporting meta-tests and the `Fiber.dispose()` stop barrier.
  Production continues to use the native kernel.
- Added opt-in unit-worker limiting for busy shared hosts and unpackaged native
  loading through `--extensionDevelopmentPath` in the isolated test profile.
  Default test modes remain unchanged; no deadlines or assertions were weakened.
- Repaired existing UI test synchronization: Revert lookup/click is atomic when
  recomputation removes the peek; Vim table-motion tests await the authoritative
  whitespace edit before capturing their baseline; native focus recovery clicks
  neutral workbench chrome when window activation leaves its document unfocused.
  No browser/native scenarios were added or ported.
- Verification: `MARKDOWN_WORKBENCH_TEST_CONCURRENCY=2
MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1 xvfb-run -a pnpm check:full` passed in order:
  check (1,743 unit passes, 23 intentional Cordis skips), Chromium (276 passes),
  native VS Code 1.142.0 (23 passes). Focused repairs also passed Revert 3/3,
  Vim table variants 12/12, and the native Git sequence 2/2. Earlier fuzz deadlines
  under shared-host load passed unchanged with bounded workers.
- `pnpm package` and the existing 10 MB VSIX size/file check passed (4.66 MB).
  The VSIX was only built locally; no installation, merge or publication occurred.

## gitBlame follow-up — Live Preview panel host wiring, 2026-10-16

The panel host feature list omitted `gitBlameHost`, despite its manifest and
bundle export. The webview's default-on renderer therefore received
`PluginDisabled` for its blame/identity requests and quietly hid the EOL chip.
Registered the host beside `gitGutterHost` through the existing resource-scoped
enablement path; no catalog-loader or rendering change is needed.

Added a unit regression through the real `hostFeatures` entry point and paired
RPC endpoints. It checks default startup, panel-document binding, disable and
re-enable, repository subscription cleanup and the minimal preset. Before the
fix it fails on `gitBlame/blameLine` with `PluginDisabled`; after the fix,
focused gitBlame/git-blame units (48/48) and `pnpm check` (1,744 unit passes,
23 intentional Cordis skips) are green under Node 22. Sample-vault GUI
acceptance remains VERIFY-NEEDED for Grok Bot; the existing manual plan already
covers the behavior. No source suites ported and no VSIX, merge or Marketplace
publication.

## gitBlame follow-up — Filesystem root when vscode.git is empty, 2026-10-16

GUI verify on tip `7d1c067` still painted no EOL chip. The Extension Host had
registered `gitBlameHost`, but `vscode.git` logged `repositories (0)` for an
empty window (`isEmptyWorkspaceTrusted`) while `00-home.md` was opened as a
loose file. Default `git.openRepositoryInParentFolders: prompt` never opened
sample-vault, so `getRepository` stayed null and blame soft-hid as
`unavailable`.

`NativeGitAccess` now falls back to `git rev-parse --show-toplevel`
(`discoverGitRoot`) for blame and identity when the API has no repository.
Prefer the open API root when present. Unit regression covers discovery from a
nested path and blame using only that root. Focused gitBlame/git-blame units
49/49; `pnpm check` 1,745 unit passes, 23 intentional Cordis skips (Node 22).
No VSIX or merge.

## gitBlame follow-up — Discovered-root RepositoryWatch enrollment, 2026-10-16

Codex re-review of tip `a22ea91` REQUEST CHANGES'd one P2: discovered roots
only wrote `rootsByUri` and never enrolled in `RepositoryWatch`, so an
empty-window chip could keep stale attribution after a terminal amend without
a note edit (no generation advance / `changed`), and identity cache keyed by
generation stayed warm across disable/re-enable for that root.

`RepositoryWatch.enrollDiscovered` plus `bindDiscoveredRoot` (Node `fs.watch`
on `.git` HEAD/refs/config/logs) give discovered roots the same lifecycle-
managed invalidation as API repositories. `NativeGitAccess` enrolls on
discovery and clears FS bindings with API watches on detach/enablement.
Unit regressions cover enroll/invalidate and a real amend without note edit.
Follow-up hardening: directory (not file) watches so atomic `config` replaces
keep firing; linked-worktree `commondir` watch; `identity` retains the watch
lease; symlink roots use `canonicalPath` for containment. No VSIX or merge.

### Markdown Outline display labels — 2026-10-16

- Named the heading tree **Markdown Outline** and its command **Toggle Markdown
  Outline**. Updated setting descriptions, generated contributions, documentation,
  comments and existing test strings. Plugin, view, command and setting IDs remain
  unchanged. Synced the identity allowlist with the updated documentation.
- The contribution unit test also checks the view title under the existing
  `markdownWorkshop.outline` ID; the existing native outline scenario uses the new
  accessible section name. No browser or native scenarios were added.
- Validation: `MARKDOWN_WORKBENCH_TEST_CONCURRENCY=2
MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1 xvfb-run -a pnpm check:full` passed in
  order under the shared suite lock: check (1,743 unit passes, 23 intentional
  Cordis skips), Chromium (276 passes), native VS Code (23 passes). Native loading
  used the cached VS Code 1.142.0 executable and a disposable profile; no VSIX was
  built or installed. The generated package differs only in the four display
  strings, and a case-insensitive search including wrapped lines found no old
  panel-label references.
- Post-PR GUI label confirmation and the PR link are tracked in
  `/workspace/plans/mw-indent-guides/STATUS-outline-rename.md`.
- Additional identity audit: `bash scripts/check-identity-rename.sh` reports one
  unchanged baseline hit at `test/unit/gitBlame/coexistence.test.ts:41`, a negative
  assertion that the old setting key is absent. That line is identical at base
  `2e87720`; this label rename introduces no identity-audit hits.

### Workshop product-copy sweep — 2026-10-16

- Updated current product wording in the README, outline/wiki plugin READMEs,
  manual test plan, parity/design docs, product comments and existing test titles.
  The manual inventory generator now writes the current Workshop result header.
- Renamed the Marp keep command to `markdownWorkshop.marp.keepInWorkshop` in its
  manifest, runtime registration and command inventories. The displayed command
  remains **Keep Marp Deck in Workshop**. There is no compatibility alias.
- Generated contributions keep the **Markdown Workshop** configuration title and
  command categories. The earlier Settings screenshot is consistent with a stale
  installed extension. Grok Bot owns fresh host installs and GUI confirmation,
  tracked as VERIFY-NEEDED in the external outline-rename status file.
- Validation: `MARKDOWN_WORKBENCH_TEST_CONCURRENCY=2
MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1 xvfb-run -a pnpm check:full` passed in
  order under the shared suite lock: check (1,743 unit passes, 23 intentional
  Cordis skips), Chromium (276 passes), native VS Code 1.142.0 (23 passes).
  Native loading used the cached executable and a disposable profile. Existing
  command-registration parity passed; no browser/native scenarios were added.
  The generated package differs only in the Marp command ID and its palette entry;
  configuration title and every command category are **Markdown Workshop**.

### Nested-list indentation guides — 2026-10-16

- Fixed competing guide systems: source-column `ch` backgrounds were painted
  beneath list whitespace that Live Preview replaces with fixed `1.6em` steps,
  while list spacer widgets painted another set. The indentGuides plugin now
  owns list-row backgrounds using the renderer's existing depth/step variables,
  including soft wraps, and its owned editor class gates all guide painting.
- Source-column guides are excluded from parsed list prose in Live Preview,
  including separate continuation lines, whose layout the renderer does not
  normalize. Code blocks, quoted lists, non-list indentation and Source mode
  retain their previous source-column behavior. No document edits or list-layout
  changes are introduced.
- Added six pure unit cases for tabs, ordered/task nesting, continuations and
  code/quote preservation. One inexpensive regression in the existing Chromium
  layout harness checks marker/guide geometry, soft wraps, Source-mode round
  trips and disposal. It fails against the original production files with three
  duplicate source-guide rows and passes with the fix. Manual acceptance and the
  plugin README document the continuation-line limit.
- The pinned `~/Code/human-learning` checkout is absent on this host. No source
  suites or proprietary assets were copied; no ledger retirement is needed.
- Validation: Node 22.20.0 with `MARKDOWN_WORKBENCH_TEST_CONCURRENCY=2
MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1 xvfb-run -a pnpm check:full` passed in order:
  check (1,749 unit passes, 23 intentional Cordis skips), Chromium (277 passes),
  native VS Code 1.142.0 (23 passes, disposable profile). Focused units (9/9,
  including existing list tests), scoped lint and Chromium layout tests (2/2)
  also passed. Synthetic before/after screenshots are in
  `docs/images/indent-guides-{before,after}.png`. The native suite's unrelated
  regenerated screenshots were restored. No VSIX was installed; no Marketplace
  publication or merge was performed.

### Faster configurable text-selection drag scroll — 2026-10-16

Investigated both drag paths: CodeMirror 6.43.14 owns main-note mouse selection
and scrolls by 8 px per 50 ms near an edge (160 px/s), while tables and property
ordering already use the faster shared `EdgeScroll` helper. Added resource-scoped
`markdownWorkshop.editor.dragScrollSpeed` (number 1–10, default 4); 1 restores
CodeMirror's original speed. The editor's validated config/RPC and settings
compartment carry updates without recreating the view or selection.

A public mouse-selection-style observer starts extra animation-frame scrolling
using `EdgeScroll` with an injected velocity curve. It adds only the requested
motion above 1x, leaving CodeMirror's timer responsible for selecting, including
word/line, Shift/Mod and atomic-range behavior. Release, cancellation, blur,
native text drag, typing and view disposal release the extra frames/listeners.
Table selection/handles and property reordering keep their existing curve.
README, editor documentation, settings/parity inventories and manual Editor
scenario 8 describe the range, scope and owner-run feel/selection checks.

New unit coverage checks config and RPC boundaries, curve scaling, stationary
dragging, both axes, live changes without replacing text/selection, and gesture
cleanup/isolation. Host settings coverage includes the shared settings contract,
defaults, resource reads and generated scope. The existing gutter-selection
Backspace assertion now waits for the authoritative host text, matching the
other operations in that file; its failure snapshot showed the local deletion
before the test read the host's previous text. No expected value or test deadline
changed. No source tests were ported and no browser/native scenarios were added.
The pinned `~/Code/human-learning` checkout is absent on this host;
investigation used this checkout and the installed CodeMirror dependency.

Validation: focused editor/settings/shared-helper units pass (27/27), and the
existing fence/gutter scenarios pass five repeats per mode (10/10). A disposable
Chromium diagnostic held the pointer still near the bottom edge for 0.8 s in
Live Preview and Source mode: 1x moved 128 px, 4x moved 512 px, and 10x moved
1,272–1,280 px. Selections extended with stable anchors, mouseup stopped scrolling,
and no page errors occurred. This is automated evidence, not owner acceptance.
The required sequential full gate passed with
`MARKDOWN_WORKBENCH_TEST_CONCURRENCY=2 MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1
VSCODE_EXECUTABLE=/workspace/worktrees/mw-indent-guides/.vscode-test/vscode-linux-x64-1.142.0/code
xvfb-run -a pnpm check:full`: check (1,757 unit passes, 23 intentional Cordis
skips), Chromium (276 passes), native VS Code 1.142.0 (23 passes). The initial
native launch used an incomplete cached host; the final run used a verified
complete executable with the harness's private profile and display. Native checks
used the existing unpackaged mode; no local VSIX was built or installed. Generated
native screenshots were restored. Raw gate and diagnostic logs are in
`/workspace/plans/mw-indent-guides/`. Default feel and Obsidian parity remain owner
acceptance.

## Scrollbar keeps Live Preview — 2026-10-16

The confirmed path is missing viewport inline decorations while Live Preview
remains active, rather than a mode or native-editor switch. The pointer tracker
captures `mousedown` on the entire editor DOM, including the note scrollbar.
`HybridInline.update` then mapped only the previous viewport's decorations for
as long as the pointer reveal freeze stayed active. Newly visible headings,
links, emphasis and fences therefore showed their Markdown syntax. Document-wide
block decorations (including rendered tables) could remain, matching the mixed
rendered/source appearance in the owner's screenshot. Reclaim, RevealRouter,
scroll restoration and scroll persistence have no scrolling-to-Source call path.

Allow viewport changes to rebuild inline decorations using the existing frozen
reveal ranges. Selection-only pointer updates still map decorations, composition
still maps even on viewport changes, and release reveals the live selection as
before. Name the existing view-plugin class for direct unit coverage. No editor
mode, native navigation, protocol, dependency or setting changes.

Five unit cases cover held scrollbar paging in both directions, selection
extension into a new viewport and release, selection-only decoration stability,
ordinary viewport changes, and IME mapping. Update the Live Preview README and
add the owner-run scrollbar/scroll-arrow/track, wheel, PageUp/PageDown, Vim and
Cursor scenario to the manual plan. No browser/native tests or source suites
were added or ported. The pinned `~/Code/human-learning` checkout is absent;
only this checkout and its installed CodeMirror source were inspected.

Validation: the original update gate failed the two new viewport/freeze cases
(missing rendered heading); the other three cases passed. With the fix, the five
regression cases pass. Under `/tmp/markdown-workshop-test-suites.lock`,
`MARKDOWN_WORKBENCH_TEST_CONCURRENCY=2 MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1
xvfb-run -a pnpm check:full` passed in order: formatting, lint, all TypeScript
projects, 1,748 unit passes (23 existing intentional Cordis skips), contributions
check, 276 Chromium passes and 23 native VS Code 1.142.0 passes. Native tests used
a complete private runtime in this worktree's ignored `.vscode-test`, a private
Xvfb display and the harness's disposable home/profile/extensions directory.
No VSIX was created or installed. Cursor-specific manual acceptance remains
owner-run.

Optional read-only local `codex review` (gpt-6.1-sol, xhigh) found no blocking
correctness bugs in the viewport/freeze, release or composition paths. It ran no
tests or builds and made no changes.

## Table wheel feel from the first tick — 2026-10-16

The table widget's vertical wheel handoff used an immediate `scrollBy`, while
ordinary prose used Chromium's native wheel scrolling. Forwarded ticks now use
native smooth scrolling from their first event. One motion destination belongs
to the tables plugin in each panel and is injected into its widgets, so rapid
ticks accumulate their full distance even before the first frame. Reversals
start at the visible position. Other wheel/input gestures, selection/document
navigation and disposal cancel pending motion; reduced-motion preferences keep
immediate movement. Existing gesture guards, delta units and note-edge chaining
remain in the table router.

Nine new unit cases cover first/later ticks, fractional bursts, reversal, limits,
interruption, changing geometry, reduced motion and independent panels. The
existing plugin lifecycle unit also exercises input interruption and disposal.
The existing two selected-row browser scenarios await the full wheel distance
before reversing or checking the horizontal axis; no browser/native scenario
was added. The existing outline fixture now declares a definite viewport height
before its unchanged centering assertions, preventing content-sized panel setup.
The Tables README and manual acceptance steps cover the behavior.

One-off measurements used the original `2e87720` build and the changed build in
Chromium 156.0.8078.4 with native smooth scrolling enabled, on a private Xvfb
display with OS wheel-button events.
The original table tick moved 120 px synchronously, versus zero synchronous
movement and a 3 px first animation step after the fix. Three isolated table
ticks changed from three scroll samples to 30; a rapid three-tick burst retained
all 360 px. A stationary-pointer table-to-prose crossing reproduced the original
jump followed by native animation, and animated throughout after the change.
Native prose already animated from its first tick. Immediate pane-restore cases
showed the same table/prose distinction; EdgeScroll and a velocity warm-up were
not involved in this reproduction.

Checks: full `pnpm check:full` passed sequentially under the shared suite lock:
1,752 unit passes with 23 intentional Cordis skips, Chromium 276/276, and native
VS Code 1.142.0 23/23. The run used two unit workers, a private Xvfb display,
unpackaged extension loading and a verified complete private VS Code runtime.
Focused validation also passed 61/61 affected feature/command/wheel units, the
existing table wheel Chromium cases 2/2 (Vim on/off), and three consecutive runs
of the existing native table strip case.

The shared state-only feature fixture models panel/scroller event targets for
the owned listeners. Existing outline checks use a definite viewport height;
native table strip clicks use current locator geometry and wait for the new
cell's focus before typing. Geometry, focus and content assertions are retained.
No browser/native scenario was added. The earlier incomplete VS Code cache was
replaced only in the isolated test setup; production code needed no host repair.
No source suites were ported. The configured pinned `~/Code/human-learning`
checkout is absent on this host. This is separate from the scrollbar/preview
follow-up and changes the table wheel handoff only; no sibling worktree or drag
EdgeScroll implementation is part of this phase.

## PR #70 accepted wheel review findings — 2026-10-16

Finding 1: the motion owner now reports whether a tick can extend its clamped
destination before the router prevents the event. Further outward ticks chain
when the destination has already reached an edge, even with the visible note
still mid-animation. Recognized table ticks bypass the bubbling interruption
listener so chaining does not stop the existing animation short of that edge.

Finding 2: intermediate fractional scroll positions no longer count as arrival.
Exact arrival still settles motion; the note's own `scrollend` also releases
rounded CSSOM destinations without inferring completion from subpixel distance.

Finding 4: recognized vertical table wheel input emits the public
`editor/scrollInput` event. The editor owns its listener and clears only that
panel's pending saved-position restore, including queued geometry corrections.
The hook runs for vertical boundary ticks as well as forwarded motion; horizontal,
Shift-wheel, zoom, already-handled and noncancelable events retain their guards.
No plugin imports another plugin's implementation.

New unit coverage exercises both in-flight note edges and reversal, intermediate
fractional progress in both directions, public event wiring for table restore
cancellation versus unrelated gestures, queued correction cancellation and panel
isolation. The existing wheel lifetime unit checks rounded `scrollend` settlement.
README and manual acceptance updates describe those behaviors; no browser/native
scenario was added.

Finding 3 remains deferred under the recorded judgment: an external viewport
change in the same direction has no reliable ownership signal without a broader
motion redesign. Section-click navigation and the unrelated gutter-selection
Backspace assertion are unchanged. The pinned source checkout remains absent;
no source was copied or modified. GUI verification of these new corrections is
pending the parent owner's unpackaged DISPLAY :7 acceptance pass.

Validation: all 144 affected unit tests passed. The three selected regression
tests each failed against the old code, then passed with these corrections.
Full `pnpm check:full` passed sequentially under
`/tmp/markdown-workshop-test-suites.lock`: 1,808 unit passes with 23 intentional
Cordis skips, Chromium 276/276 and native VS Code 1.142.0 23/23. The run used two
unit workers, a private Xvfb display and the complete private VS Code runtime
with `MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1`; no VSIX was built or installed.
Logs and exit records are `wheel-feel-p2-{baseline-regressions,affected-units,check-full}`
under `/workspace/plans/mw-indent-guides/`. The baseline exit 1 is the expected
three-test regression proof; affected units and the full gate both exited 0.

### Cursor hunk navigation through native editor reclaim — 2026-10-16

Native text-to-custom transfers now capture the native selection start and
convert it to the editor's LF coordinates before delivering it to the exact
opened panel through the existing reveal router and validated links RPC. Cold
panels wait for registration and their webview session; newer navigation and
provider disposal cancel pending delivery. Native activation snapshots also
update in-flight transfers when a cold editor appears after the tab event.
Native command selection changes cover reused text tabs and repeated hunk jumps during the tab cooldown.
Explicit Open as Text bypasses and Cursor Edit leases continue to suppress
reclaim. The bridge registration now belongs to the editor provider's lifecycle.

Unit coverage adds new/existing destinations, same-URI split isolation, late
selection during warming, CRLF, readiness/recreation, supersession/disposal,
command-only selection handling and native bypass/lease/association gates. A
links-host test carries a hunk offset across the validated navigation RPC after
webview readiness. The owner-run Cursor gesture scenario is documented in
`docs/MANUAL_TEST_PLAN.md`; no browser/native cases were added or source suites
ported. Baseline regression and full-check logs are kept with the task status
in `/workspace/plans/mw-indent-guides/STATUS-hunk-navigate.md`.

Limit: the public CustomTextEditorProvider callback carries no selection. A
direct custom-editor open that emits no native selection cannot be recovered
by this bridge; the exact Cursor review-arrow gesture remains a manual
acceptance item. The pinned human-learning checkout is absent on this host;
no reference repository was changed. Validation uses the existing unpackaged
native harness with an isolated profile, without generating or installing a
VSIX. No merge or Marketplace publication is included.

Validation: final `check:full` passed with 1,767 unit tests passing and 23
existing Cordis stub skips, 276 Chromium cases and 23 native VS Code 1.142.0
cases. Five reveal regressions fail against starting commit `2e87720`; the
late-activation regression also fails against the preceding handoff
implementation. All new automated coverage is unit tests. The full run used
a complete private VS Code runtime and the isolated unpackaged harness; no
VSIX was generated or installed locally. Generated documentation screenshots
were restored after the run. The original Cursor gesture remains unverified.

## Sticky scroll — 2026-10-16

Added the opt-in `stickyScroll` feature, following the existing resource-scoped
plugin enablement setting. `markdownWorkshop.plugins.stickyScroll.enabled`
defaults to false; `markdownWorkshop.stickyScroll.maxLines` defaults to five,
with a range of one through six, rounded down. Both Live Preview and Source
show document-level ATX/Setext ancestor headings after they scroll out of view.
The overlay preserves document layout and panel isolation, forwards wheel
input to the note, and uses editor navigation history for heading clicks.
Config changes preserve the index and other plugins' state; disposal removes
the overlay, index, listener and scroll margins. Rows use VS Code theme tokens
and stay within one third of the editor's height.

New unit coverage exercises syntax/section boundaries, skipped levels,
duplicate/empty labels, full-document indexing and edits, measured chrome,
row budgets, navigation, wheel units, queued-measure teardown, resource settings
and feature lifecycle. Plugin README, generated settings, capabilities, design,
parity inventory and owner-run manual scenarios describe the contract. This is
an intentional extension beyond Obsidian's core features; lists, quotes and YAML
keys do not add rows, and section switches have no push animation.

The pinned `~/Code/human-learning` checkout is absent; implementation uses the
current shared Markdown parser and editor APIs. No source suites were ported,
so the existing retired source-test ledger is unchanged. No new browser/native
scenarios were added. No VSIX is built or installed; native checks use the
existing unpackaged development-path option with an isolated profile and
private display. Empty ATX labels are normalized locally so a bare marker is
shown as an untitled heading without changing other metadata consumers.

Validation: focused sticky units 11/11. The sequential local full gate passed
with two unit workers and unpackaged native loading: `pnpm check` (1,755 unit
passes, 23 existing Cordis skips; format/lint/all TypeScript projects and generated
contributions green), Chromium 276/276 and VS Code 1.142.0 23/23. The complete
VS Code binary in the indent-guides worktree was used read-only, with this
checkout's own disposable profile. Captures outside the repo show the enabled
chrome in both modes and its removal on disable; the synthetic capture wrapper
needed a bounded viewport. Owner-run visual acceptance remains in the manual
plan. No VSIX, merge or Marketplace publication.

## One extension, one core, host services — 2026-10-17

Markdown Workshop and PDF Workshop now ship as one extension, "Workshop:
Markdown and PDF" (`t04dj14n9.vscode-workshop`), from a pnpm workspace:
`packages/core` (the plugin core), `packages/agents` (what both products hand
to agents), `packages/markdown`, `packages/pdf`, and a composition root in
`src/extension.ts` that starts both products in one plugin tree. Both
products' editors are registered up front, and notes link to PDFs: a link or
embed card to `paper.pdf#page=3` opens PDF Workshop at that page (through its
Open Location command, which now takes a view column for side opens).

The plugins run on `@workshop/core` over Cordis 4.0.0-rc.11 (pinned; rc.13
since #757): the
in-house kernel and PDF's runtime are deleted. The core adds joined,
last-first release, abandoning a start, optional services, a ranked event bus
and an ownership tree; its 23 conformance scenarios pass (stock Cordis: 6).
Plugins declare what they read (`inject`) and publish (`provides`); the core
refuses anything else, and the plugin graph is derived from those
declarations (the hand-kept provider table is gone).

The `workshop` host interface is split into focused host services
(`hostDocuments`, `hostCommands`, `clipboard`, `dialogs`, `views`,
`activeEditor`, `settings`, `workspace`, `storage`, `extensions`,
`navigation`, `customEditors`, `agentHost`, `git`, `diffViews`), each always
present; plugins inject the ones they use and tests build them with
`fakeHost(overrides)`. One `PluginSwitch` runs every feature switch (window,
panel host and webview plugins).

Agent integration: the IDE context core, the handoff text and their contract
fixtures exist once, in `@workshop/agents` (the hash-pinned twins are gone).
PDF's `get_current_note_selection` MCP tool reads Markdown Workshop's
selection through a `noteSelections` service the composition root provides.
In Cursor, Cmd/Ctrl+L and Cmd/Ctrl+K on a Live Preview selection now reach
Cursor Chat and Edit: Cursor's own bindings outrank every extension's, so the
webview answers those keys itself (checked in real Cursor 3.23).

Fixes found on the way: each product's settings commands list only its own
settings; the PDF harness passed `--password-store=basic` on macOS, where
VS Code 1.142 never opens its window; the real-VS Code specs hold on 1.142
(exact palette matches, the modal Settings editor, the chat side bar); doc
screenshots are written only with `UPDATE_DOC_SCREENSHOTS=1`; Vim screenshots
whose names differed only by case are renamed.

PDF code now follows the repository's Prettier and ESLint configuration;
its extension and shared code meet the size limits, and the viewer's React
hooks are being split to them (the remaining exemption is listed in
`eslint.config.mjs` and pinned in `test/unit/lint-rules.test.ts`).

Validation (macOS, isolated profiles): `pnpm check` green (core 74, agents 47,
Markdown 1,794, PDF 378 unit tests); real VS Code 1.142: PDF 25/26 with one
skipped performance spec, Markdown 22/23 (the git diff editor spec fails as
before the merge); real Cursor 3.23: see the session report.

## Obsidian, measured; one PDF load protocol; Cursor specs; size limits — 2026-10-17

Behaviour was compared with real Obsidian in a throwaway vault and profile
(never the owner's), driven over the DevTools protocol, by giving it and
Workshop's editor the same note, selection and keys and comparing the note
and selection after. 172 of 182 key cases now match; the rest are kept on
purpose (Cmd+D, Alt+Up/Down and Cmd+Enter keep VS Code's meaning; removing a
comment also removes its padding). `docs/OBSIDIAN_KEYS.md` lists them.

- Lists and quotes: Backspace deletes one character; Home and Cmd+Left stop
  at an item's text; Shift+Enter lines up with it; Tab indents the line
  wherever the caret is; moving a numbered item renumbers both lists, and an
  edit inside a list renumbers it (opening a note never does); Enter keeps
  the space before the caret, steps out of an empty quoted line, and starts
  an item from a continuation line.
- Pairing and formatting: = ~ $ % wrap a selection; the third backtick
  closes the fence on the next line; Cmd+/ comments the word or selection;
  Cmd+K leaves the caret in the empty URL or label; Cmd+L toggles a checkbox
  (Cursor keeps Cmd+L for its chat); pasting a URL over text links it.
- Blocks: display math keeps its preview below its source while editing
  (PR #76 had removed it) and its source is highlighted TeX; a click selects
  the formula, the inline formula, or the whole callout; rendered fences
  (Mermaid, queries, processed code) reveal only from their Edit button.
- Layout (`docs/OBSIDIAN_LAYOUT.md`): heading, list, quote, code, checkbox,
  math, callout and table spacing now match Obsidian's measurements within a
  pixel; line numbers and indent guides follow.

PDF: each `load` message carries its number and the viewer echoes it. A
reload sent before a new viewer page said ready made the page count one load
more than the extension, which then dropped every report (no page in the
status bar, no outline, no selection); seen in real Cursor.

Cursor: the PDF real-editor specs run in Cursor 3.23 (title actions and the
context menu through the palette, where Cursor's menus are native), 23
passing; the two zen specs still fail there.

Size limits: the PDF viewer, the agent bridge and IDE context are split to
the limits, and the last exemption is gone; only tests are exempt.

The table specs pass on macOS (grips need a hover; Shift+wheel is a
Windows and Linux step), and the Vim caret spec measures the caret itself.

Validation (macOS, isolated profiles): `pnpm check` green; Markdown browser
suite 284/287 with three timing flakes that pass alone; PDF browser 174/174;
real VS Code 1.142: PDF 25 (+1 skipped), Markdown all but the git diff
editor spec; real Cursor 3.23: PDF 23/25.

## Cursor: the status bar after zen, the diff takeover; full runs — 2026-10-17

PDF zen in Cursor left the status bar hidden for good. Cursor 3.23 (stock,
not only this machine's install) saves `workbench.statusBar.visible: false`
when Zen Mode hides the status bar, then reads that setting on the way out
and leaves the bar hidden; VS Code keeps zen out of the settings. PDF zen
now notes the reader's own value as it begins and puts it back when zen
ends, by the Exit button, Esc Esc, the command or core's own toggle, and
only if zen changed it (`pdfZen/status-bar.ts`). In VS Code it never
writes. Cursor's own Zen Mode, outside PDFs, still has the bug.

The rendered git diff takes over Source Control's diff in Cursor too (Cursor
replaces its tab objects, so the stale tab is looked up again before it is
closed), and the git specs wait for Source Control there.

Validation (macOS, isolated profiles): `pnpm check` green; real VS Code
1.142: PDF 25 (+1 skipped), Markdown 23/23; real Cursor 3.23: PDF 25 (+1
skipped), Markdown 23/23. One earlier Cursor run froze after the
16,000-block load-time spec and timed out the three specs after it; the
rerun and those specs alone pass.

## Clicks, measured against Obsidian — 2026-10-17

Mouse behaviour was compared with real Obsidian in the throwaway vault: the
same note in both editors, a click on the same rendered element (plain, Cmd,
Cmd+Alt, Alt, Shift and double clicks; the middle and both edges of the
text), then the note, the selection and whatever each tried to open or
search. All 74 cases now match (`docs/OBSIDIAN_REVEAL_RULES.md` rule 12).

- Cmd-click opens a note in a tab of its own, one VS Code keeps rather than
  the preview the next link replaces, as Obsidian opens a new tab. The link
  request gains `tab`, and the host's `Navigation.open` takes a place (here,
  tab or side) instead of a side flag; the public `LinkRequest` has `tab`.
- A click on the last pixel or so of a link's text opened nothing: Chromium
  hit-tests it as the line. The click handler now also looks for the link
  whose box holds the point (`links/clicks.ts`, split from the webview).
- Tags are text styled as tags, never a button: a click places the caret
  and searches for the tag, as in Obsidian.
- A click on an embedded note selects its source, links inside it still
  open; a click on an image, embedded or inline, does nothing
  (`embeds/clicks.ts`). A click on a drawn rule selects its source
  (`livePreview/rule-click.ts`).
- Kept on purpose: a checkbox inside a plain quote is rendered and toggles,
  as in Obsidian's reading view (its Live Preview leaves `> - [ ]` as text).

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Folding, measured against Obsidian — 2026-10-17

The same fold commands were run on the same notes in the throwaway Obsidian
and in the editor (headings, lists, indented text, code blocks, callouts; the
caret on every line), comparing the lines left visible. All 122 cases match.

- Toggle Fold acts only on a section that starts on the caret's line, as in
  Obsidian; CodeMirror's command folded the section around a body line.
- Fold All folds nested sections too, so unfolding one leaves the ones
  inside it folded.
- New: Fold More (the innermost open section around the caret, then the next
  out) and Fold Less (the outermost folded one), and Toggle Fold Properties.
  The fold commands live in `folding/commands.ts`.

Validation: `pnpm check` green; unit tests pin the measured lines; Markdown
browser suite 284/284.

## HTML paste, measured against Obsidian — 2026-10-17

The same HTML (formatting, headings, nested and numbered lists, tasks,
tables, code, quotes, links, images, Google Docs and GitHub markup) was
pasted into the throwaway Obsidian and into the editor, comparing the note.
59 of 60 cases match.

- Written as Obsidian writes it: `_italic_`, one space after `-` and `1.`
  with nested lines four spaces in, `---` rules, compact tables with the
  `align` attribute's alignment and short rows left short, and link and
  image titles.
- Fixed: a link address with a space was pasted raw, which ends the address
  in Markdown; spaces are now `%20`, and parentheses are escaped, as in
  Obsidian.
- Kept on purpose: Markdown characters in the copied text are escaped, so
  the note shows what was copied (Obsidian turns `*a*` from a page italic).

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Editor commands, measured against Obsidian — 2026-10-17

Each editor command both have was run on the same note and selection in
the throwaway Obsidian and in the editor; 144 of 150 cases match
(`docs/OBSIDIAN_KEYS.md`, Editor commands).

- Fixed bugs: a heading, list or quote marker on an empty line left the
  caret before it; Numbered list on a bullet item gave `1. - item`.
- As in Obsidian: list markers replace each other (a task's box goes too);
  Cycle list/checklist makes plain text a bullet first; bold and the other
  markers wrap each selected line on its own; inline math wraps the word at
  the caret (through the formatting service); Insert callout and Insert math
  block wrap the selected lines; Insert table adds Obsidian's empty table
  after the line; Insert horizontal rule, wikilink, embed and footnote place
  text and caret as Obsidian does.
- New: Open Link in New Tab (`editor:open-link-in-new-leaf`).
- Kept on purpose: Insert Footnote puts the caret in the definition, where
  Obsidian opens a popover.

Validation: `pnpm check` green; Markdown browser suite 283/284 (the table
line-number spec, which passes 30 of 30 alone).

## More than one caret; Obsidian's other editing commands — 2026-10-17

The editor allowed a single caret only (`allowMultipleSelections` was never
on), so Alt-click, Add Cursor Above/Below and Cmd+D could not work. It now
allows several, as Obsidian and VS Code do: Alt-click adds a caret (as in
both), Cmd+Alt+Up and Down add one above or below (VS Code's keys; Obsidian
binds none), and Cmd+D adds the next match (VS Code's meaning, which the key
was documented to have but did not, since VS Code's own command does not
reach a webview).

Obsidian's commands Workshop lacked, measured against Obsidian (18 of 19
cases match; Clear Formatting keeps link syntax, where Obsidian turns
`[l](u)` into `lu`): Insert Code Block, Insert Tag, Clear Formatting,
Delete Paragraph, Add Cursor Above and Below, and Duplicate Row and Column
for tables.

Validation: `pnpm check` green; Markdown browser suite 284/284; real VS Code
and Cursor Markdown 23/23 each; Cmd+Alt+Up checked in real VS Code (three
carets, one undo).

## Properties commands; Toggle Spellcheck — 2026-10-17

Measured against Obsidian in the throwaway vault:

- Add Alias: an empty `aliases` property (unless there is one), then the
  caret in its input; matches Obsidian's note and focus.
- Clear File Properties: the whole properties block goes.
- A new properties block is written right before the note's text, as
  Obsidian writes it; Workshop added a blank line after it (Add File Property
  too).
- Toggle Spellcheck flips `plugins.spellcheck.enabled`, with the other
  setting toggles.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Property lists, written as Obsidian writes them — 2026-10-17

Measured by editing the same properties in the throwaway Obsidian: it writes
an edited list as a block list two spaces in (`tags:\n  - a`), whatever its
shape before (`[a]`, `a`, `- a` at column zero), quotes items only where YAML
needs it (`"123"`, `"#hash"`, not `a, b`), and writes an empty list as a bare
`tags:`. Workshop wrote flow lists (`[a, new]`, or `aliases:\n  [One, new]`
after a block list). Now all 15 measured cases match.

Fixed bugs: removing the last item of a list did nothing (the empty list
read back as no value and the edit was refused), and adding to a list
written at column zero (`tags:\n- a`) did nothing.

Kept: a list with a comment after it on its line keeps its style, so the
comment stays where it was.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Property fields: Select All, text values — 2026-10-17

Editing a text property was compared with Obsidian, by typing the same
values into the same field.

- Fixed a bug: Ctrl/Cmd+A in a property field selected the whole note and
  moved the caret into it (the browser's own Select All, in a field inside
  the editor), so the next keys typed into the note body. The Properties
  sheet now selects the field's text, as Obsidian does, and keeps the key
  from VS Code's Select All (`properties/select-all.ts`).
- A text value loses trailing spaces and keeps leading ones, as in
  Obsidian; values are quoted where YAML needs it (all 10 cases match).

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Rename Heading — 2026-10-17

Obsidian's Rename heading, measured in the throwaway vault: it renames the
heading at the caret and updates each link whose single `#subpath` names it,
matched as links resolve (case does not matter), in the note itself and in
every note linking to it, keeping each link's path, form and alias
(embeds and Markdown links with `%20` too); nested subpaths are left.
Workshop had no such command, and its link updates said "Heading renames do
not update `#Heading` links yet".

Rename Heading… (a host command in the link updates plugin) does the same,
asking for the new name in VS Code's prompt; a name with `# | ^ [ ]`, which
would break the links, is refused. Checked in real VS Code: the heading and
both link forms in another note are updated.

Validation: `pnpm check` green; unit tests pin the measured notes.

## Accepting suggestions, as in Obsidian — 2026-10-17

Typing and accepting the same suggestions in the throwaway Obsidian and in
the editor (a fixed suggestion list stood in for the vault in the harness):

- Tab takes a suggestion without finishing the link (`[[other|]]`), so `#`
  or `|` can follow; it used to insert a tab and leave the list open.
- Accepting a tag with Enter adds a space after it unless one follows.
- While an alias is typed after `|`, the note stays offered and Enter
  finishes the link keeping what was typed (`[[Other|ali]]|`); Enter used to
  put a line break inside the link.
- Already matching: Enter on a link or heading, reusing a `]]` already
  there, Escape.

Not compared: which suggestions are listed and in what order.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Suggestion lists, ranked as Obsidian ranks them — 2026-10-17

Obsidian's `[[` suggestion lists for 37 queries over the same notes (folders,
aliases, headings, tags) were compared with Workshop's, built from the same
files; 10 of 17 matched at first, all 37 now.

- A note matched on its path with `.md`, and every entry on its description
  too (`Unresolved link`, `H2 · file.md`): `old` offered `No Title` (o, l and
  the d of `.md`). A note now matches on its path without `.md`; an alias,
  heading or tag only on its own text.
- An alias was offered when its note's name matched (`Books` for `al`).
- A note matched only through its folder ranked above one matched by name.
- The word-start term of the fuzzy score applied to letters matched one by
  one; in Obsidian it applies only when whole words match (`rp` ranks
  `Proposal Draft` first). One scorer now serves both scoring paths.
- With nothing typed, a note's headings come in document order.

Validation: `pnpm check` green; unit tests pin the measured lists; Markdown
browser suite 284/284.

## Search queries, measured against Obsidian — 2026-10-17

The same 55 queries were run with Obsidian's search and with Workshop's
evaluator over the same notes (words, phrases, `OR`, negation, regex, case,
`tag:`, `path:`, `file:`, properties, `task:`, `line:`, `block:`,
`section:`, `content:`). 54 matched; now all do.

Fixed: a plain term did not match a note's file name. In Obsidian it does
(`Alice` finds `people/Alice.md`; the name includes `.md`), each term on
its own, while folders and the `content:`, `line:` and block operators do
not.

Validation: `pnpm check` green; unit tests pin the measured results.

## Note metadata and rendering, measured against Obsidian — 2026-10-17

Obsidian's metadata cache (public API) was read for notes full of edge cases
and compared with Workshop's metadata for the same text.

- Links, embeds and tags inside `%% comments %%` are indexed, as Obsidian
  indexes them (backlinks, renames and unresolved links see them).
- Only a note's own headings count: not one inside a list item, quote or
  callout. The outline, heading suggestions, heading links and folding
  follow, as in Obsidian (which does not fold them either).
- Reference-style links (`[text][ref]`) are not counted: Obsidian neither
  resolves them nor lists them as unresolved.
- Fixed a rendering bug: a `$$` line right after a paragraph line started no
  display math, so the formula showed as raw text; Obsidian renders it. A
  link inside it is no longer indexed.
- A link within the note shows without its `#` (`[[#Local]]` as "Local"),
  and an embedded heading that is missing says "Unable to find “Local” in
  probe", as in Obsidian.
- Kept: heading text in the metadata is the plain text (Obsidian keeps the
  Markdown), which Workshop uses consistently for matching.

Tests that pinned the old behaviour (outline with quoted headings, resolved
reference links, comment tags left out) now pin Obsidian's. The Properties
spec waits for the note before comparing it (a race that showed under load).

Validation: `pnpm check` green; Markdown browser suite 283/284 before the
spec fix, which then passed 20 of 20.

## Link resolution, measured against Obsidian — 2026-10-17

Obsidian's `getFirstLinkpathDest` and `fileToLinktext` (public API) were
compared with Workshop's resolver and link text over the same files, with
notes of the same name in several folders: 84 resolutions from four notes,
28 link texts. All link texts matched; 82 resolutions did.

Fixed: a relative link climbing above the vault root resolved nothing.
Obsidian joins a relative link to its note's folder, drops any `..` above
the root, and resolves the rest like any other link (`../B/Same` from a
note at the root finds `dup/B/Same.md`); a missing relative target inside
the vault stays unresolved. All 84 match now.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Link maps and the Tags view, measured against Obsidian — 2026-10-17

Obsidian's `resolvedLinks` and `unresolvedLinks` (public API) were compared
with Workshop's link maps for the same notes: 29 of 29 resolved entries
match, and 28 of 29 unresolved ones. Fixed: an unresolved link written with
`.md` (`[[missing.md]]`) is keyed without it, as Obsidian keys it. Left: a
link with an empty path and an alias (`[[|Only Alias]]`).

The Tags pane was read in all four modes (nested or flat, by frequency or
by name). Fixed to match it:

- Every use counts, not every note: a note with `#dupe` twice counts 2,
  and a parent counts each use of its descendants.
- Case variants show under the most used spelling (`project` over
  `Project`), the first seen on a tie.
- The flat list has every path, `#nested` included when only
  `#nested/tag` is written.
- The view sorts by frequency by default, as the pane does
  (`markdownWorkshop.tags.viewSort`).

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Open pull requests #82, #81 and #75, checked against this branch — 2026-10-17

- **#82** (skip warming when a loaded text tab is reclaimed) is ported as
  is: the host code here matched main's. One test called main's public API
  (`createWorkshop`); it now uses this branch's host commands. Its manual
  timing check is in the manual test plan.
- **#81** (keep the caret on Toggle Vim, Esc and a cell click) was measured
  against Obsidian 1.12.7 before porting, and only its first fix is taken,
  done another way:
  - Toggle Vim: the caret already stayed put here, but on a long note the
    view moved (the caret's line went from 676 px to 539 px down the
    screen turning Vim off, and further turning it on). A plugin turned on
    or off now keeps the line at the top of the viewport pinned while
    layout settles, with the reading-position pin a moved pane uses
    (`ViewState.keepPlace`); CodeMirror's scroll snapshot was tried first
    and made it worse, since a reconfigure re-estimates the heights above.
    All cases now stay within 1 px.
  - Esc from Insert: not taken. Obsidian moves the caret one left, as Vim
    does, and Workshop already matched it in 8 of 8 cases.
  - Cell click: not taken. Obsidian moves the document's caret into the
    cell's source, at the clicked place, and keeps it in step while typing.
    Workshop now does the same (it used to put it at the cell's start and
    leave it there); the status bar and an agent's view of the selection
    show the place being edited. 4 of 6 positions match, and the other two
    differ only because the column is wider, so the click lands past the
    text.
- **#75** (the Cordis Stage A shim) is superseded: this branch runs fully on
  Cordis.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Word count, suggestions and the quick switcher, against Obsidian 1.14.4 — 2026-10-17

The throwaway Obsidian ran 1.12.7, the installer's version, while the owner's
Obsidian has updated itself to 1.14.4; the probe now loads 1.14.4 too (it had
downloaded the update into its own profile). REA analysed the 1.14.4 package
(`analyze_javascript_application`) and the bundle was read to find the logic
behind each behaviour, then each was measured in the probe. No Obsidian code
was copied.

- **Word count** (measured on 76 texts, all matching now). A word is a run of
  letters, digits, hyphens and apostrophes, where `,` and `.` join digits only;
  a lone `-` bullet is a word; Han and kana count one each while Korean runs
  whole words; combining marks end a word, except in Tamil. Characters are the
  text's length, line breaks included. Workshop counted Korean per character,
  split `1,000`, kept `_` inside words, and left line breaks out.
- **Fuzzy search.** 1.14 changed it ("matches where your letters start words
  now rank higher"): a letter matched inside a word, not right after the one
  before it, now costs a tenth. Workshop's matcher is rewritten to Obsidian's
  rules: words in order (not out of order), then letters; camelCase capitals
  and digits start words; no Unicode normalization. Its scores and ranges
  equal Obsidian's public `prepareFuzzySearch` on 2,463 query and text pairs.
- **Suggestions.** A note matches on its name, or its path a point lower (not
  "every name match first"); an excluded note is offered 10 points lower; tags
  come from every tag path, parents included, by name; blocks match every word
  of the query. With nothing typed, notes come newest first. The 36 measured
  queries match except exact ties, which follow each app's file order.
- **Quick switcher.** The same scoring; attachments are listed, as Obsidian's
  default "Show attachments" lists them; excluded files rank 10 lower.

Found while reading 1.14.4, for later: link suggestions offer every block of
a note (adding its id on pick), images and other files resolve relative to
the note's folder, and highlights take a colour emoji (`==🔵text==`).

Validation: `pnpm check` green (one unrelated `gitInline` test failed once
under the parallel run and passed on rerun; logged to fix).

- The gutter-selection fence spec now waits for the selection layer to draw (it read it before the next measure under load).

## Coloured highlights and 1.14's toggles — 2026-10-17

Obsidian 1.14 added coloured highlights: one of 🔴🟠🟡🟢🔵🟣 right after `==`
colours the highlight. Measured in the probe on 1.14.4 and matched:

- **Rendering.** Live Preview hides the emoji and colours the highlight, and
  shows a swatch in the emoji's place while the caret is in it; rendered HTML
  is `<mark data-highlight="blue">`. Colours are VS Code's chart colours at
  30%, as Obsidian tints its theme's. Any other emoji stays text.
- **Toggle Red Highlight** and the five other colours (new commands). On a
  word or selection they wrap it; on a highlight they recolour it, or remove
  it in its own colour; on part of one they split it (30 measured cases).
  Two Obsidian results garble the markers when a selection runs past a
  highlight's end; Workshop does not copy those.
- **Toggle bold, italics, strikethrough and highlight** (1.14's "Toggle bold
  handles text partly selected inside existing bold markers"): a selection
  inside a span unwraps it whole, and one over spans merges them. Workshop
  used to wrap again, breaking the markup.
- **Typing `==`** that opens a highlight offers Default and the six colours.
  The suggestion framework now takes lists a source makes itself.

Also checked on 1.14.4: link resolution is unchanged (84/84 and 28/28 as on
1.12.7); "files resolve relative to the note's folder" is about notes opened
from outside a vault.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## Every block in link suggestions — 2026-10-17

Measured on Obsidian 1.14.4: `[[Note^` (and `[[Note#^`) offers every block
of the note, not only those with an id: headings, paragraphs, each list item,
quotes and callouts, code, tables, math and footnote definitions (not
properties, rules, HTML or comments). Picking a block without an id gives it
six hex digits: after a space at the end of a paragraph, list item (a parent
on its own line, before its children) or footnote, or on a line of its own
after any other block; the link is `[[Note#^id]]`. Workshop did not offer
`[[Note^` at all, and offered only blocks with an id.

Now the host reads the note's text for its blocks (`noteBlocks`), and the
picked suggestion carries the id to add: the editor adds it in the same edit
for this note, the host for another note, in both cases only if the text
just before where it goes is unchanged. Checked end to end in an isolated
VS Code with a throwaway spec (not committed): the id landed in both notes.
Not copied: Obsidian also lists its rendered footnotes section as a block and
puts that id at the end of the note.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## A flaky Git inline test — 2026-10-17

`gitInline.test.ts` failed once under the parallel run: the old table's
ghost landed on its changed row, as if the table were not a block. The test
waited for the parse with `ensureSyntaxTree`, but that finishes the parse
without changing the tree the state gives (`syntaxTree(state)` keeps the one
the state was made with); on a busy machine that tree stopped before the
table. The test now takes the finished tree with an empty transaction, as the
code block test already did; the smart-list test had the same wait and gets
the same fix. Three full unit runs passed.

## Image editing and suggestion keys from Obsidian 1.13 — 2026-10-17

Obsidian 1.13 changed images in Live Preview (the earlier click parity was
measured on 1.12.7, where a click on an image did nothing). Measured on
1.14.4 and matched:

- A click selects an image: it stays rendered, outlined, the caret at the
  embed's start. Live Preview keeps a range rendered with the caret at it
  when a plugin asks (`keepRendered`, next to the reveal freeze).
- `+` and `-` resize in steps of 25 px from the shown width, up to the
  text's width (`![[a.png|75]]`, or `![316](a.png)` for a Markdown image);
  `0` removes the size; Enter selects the file name; Tab goes where the size
  is written; Backspace or Delete removes the embed; Escape lets it go.
- Ctrl+N and Ctrl+P move through suggestions on every platform.

Checked in an isolated VS Code with a throwaway spec (not committed): a block
image and an inline one selected, resized, edited and removed. Not done:
selecting an image with the arrow keys, which the probe did not reproduce.

Validation: `pnpm check` green; Markdown browser suite 284/284.

## List paste and End, from Obsidian 1.14 — 2026-10-17

- **Pasting a list item onto an empty one** ("no longer duplicates it"):
  `- ` with `- item` pasted gave `- - item`; now the line's marker stays and
  the pasted one goes, a pasted checkbox wins, and pasted ordered items are
  numbered from the line's. 20 of 20 measured cases match, carets included.
- **End** ("cursor placement at line end with several formatting markers"):
  End stopped before the hidden `**` or `==` ending a line; it now goes to
  the line's true end, as 1.14 does (5 of 5).
- Checked and already matching: formatting around an email (`**a@b.com**`
  bold and linked, `_c@d.org_` only emphasised).

Validation: `pnpm check` green; Markdown browser suite 284/284.

## The editor commands, measured again on Obsidian 1.14.4 — 2026-10-17

The 150-case command probe (25 commands on six notes) was run again against
1.14.4: 138 the same. The 12 others are two commands:

- **Toggle Comment** now wraps as `%%text%%`, without the spaces 1.12 put
  inside, and removing a comment leaves spaces inside it. Workshop follows,
  which also ends its deliberate difference there.
- **Insert Footnote** adds the reference and an empty definition, then edits
  the definition in a popover (the probe saw the popover's editor as active).
  Workshop has no popover and keeps putting the caret in the definition, as
  documented.

Validation: `pnpm check` green; Markdown browser suite 283/284, the one failure the blink timing fixed below.

- A VSCodeVim caret spec now waits for the blink animation to run instead of sleeping 300 ms (it started late under load).

## Earlier probes run again on Obsidian 1.14.4; font size commands — 2026-10-17

The differential probes first run on 1.12.7 were run again on 1.14.4:
folding 80 of 80; clicks unchanged in Obsidian since 1.12.7 (74 cases; the
embed cases need resources the browser harness does not load, and images
were checked in VS Code); HTML paste 29 of 30 (the escaping kept on purpose);
the remaining command cases 19 of 19. A footnote popover left open by one
probe made Obsidian's active editor a popover and spoiled the next runs; the
probe Obsidian is reloaded before each set now.

New in 1.14: **Increase Font Size** and **Decrease Font Size**, a pixel at a
time between 10 and 30, with no notice. Workshop adds both, stepping the note
font size setting.

Validation: `pnpm check` green.

- Search, run again on 1.14.4: 55 of 55.
- `[[|Only Alias]]`, the last link-map difference: Obsidian records it as a
  link to a note named `|Only Alias` (a `|` splits only after a name), while
  its Live Preview shows `Only Alias`, as Workshop's does. Workshop's metadata
  now records it the same; resolved and unresolved link maps match Obsidian's
  for all 34 notes.

## Footnote popover and images that stay rendered, from Obsidian 1.13–1.14 — 2026-10-17

Two of the differences the last report left are closed, measured on 1.14.4:

- **Insert Footnote** now keeps the caret after the reference and opens a
  popover under it that edits the definition, as Obsidian does: typing goes
  to the definition, Enter continues it on a tab-indented line, Escape or a
  click elsewhere closes it, back at the reference. The definition goes one
  blank line after the note's text (Obsidian adds none after a blank line).
- **Images** never show their source for the caret or a selection since
  1.13 (embedded or Markdown, inline or alone on a line); only Enter or Tab
  on a selected image does, until the caret leaves. An arrow key from just
  beside an image selects it, the next moves past. Image blocks have no Edit
  button (Obsidian's have no hover actions). Embedded notes still reveal on
  touch. The selection outline now follows an image drawn again after a
  resize. An image also joins no reveal chain now: bold text touching an
  image reveals over its own range only (measured), not when the caret is
  in or after the image.

Checked in an isolated VS Code with a throwaway spec, and the footnote
popover in the browser harness. The popover's own editor wraps by its style,
keeping to the rule that plugins set no editor-wide options. The VSCodeVim
blink spec's poll now waits for its animation to exist.

Validation: `pnpm check` green; Markdown browser suite 284/284.

Real editors after these changes: VS Code Markdown 23/23 and PDF 25 (1
skipped); Cursor PDF 25 (1 skipped) and Markdown 23/23. Two Cursor Markdown
runs in between stalled: Cursor's workbench stopped answering right after
"Open Settings" (even an Escape press never returned), then the next specs
could not connect. The same build passed in VS Code, and Cursor passed alone
and on the next full run, so it is recorded as Cursor flakiness. The Change
Setting spec waits up to 15 s for Cursor's Settings UI to fill its search.

## PDF text selection no longer darkens where lines overlap — 2026-10-18

Reported by the owner: the PDF text selection looked overlapped. EmbedPDF
draws one box per selected line and multiplies the boxes onto the page as a
group; on tightly set lines, or a line holding a larger word, neighbouring
boxes overlap, and the 40% see-through fill painted those strips twice,
darker. Reproduced in the browser harness with a throwaway PDF (10 pt lines
on 9.5 pt leading, one 16 pt word): 16 overlapping pairs, visible stripes.

The fill is now solid: the same colour as 40% of the theme's selection on
white paper, so the page looks the same and overlaps no longer add up. The
theme colour is made opaque first, since Cursor Light's selection colour is
itself 8% opaque (the existing theme spec caught this). A unit test pins the
solid fill.

Validation: `pnpm check` green; PDF browser suite 174/174.

## Owner trial in Cursor, the draft PR and a handoff for testing — 2026-10-18

- The owner asked to try the extension in their own Cursor. `pnpm package`
  had been refusing to build: THIRD_PARTY_NOTICES.md did not list the PDF
  viewer's bundled libraries (EmbedPDF, React, Cordis, the agent bridge's
  server) since the merge; it is regenerated (b364ee8). The VSIX is
  installed in the owner's Cursor. The three older builds it replaces were
  removed (the old Markdown Workshop clashed on all 106 commands and 93
  settings), with copies kept outside the repository.
- With the owner's approval the branch is pushed and draft PR #83 is open.
  #75 (superseded), #82 (ported) and #81 (Toggle Vim fix taken another
  way; Esc and cell click left out to match Obsidian and Vim, by owner
  decision) are closed with comments pointing to it.
- `docs/HANDOFF_CURSOR_TESTING.md` hands acceptance in Cursor to Claude
  Desktop with computer use: the ground rules, the likely click-only tier
  for IDEs, fifteen checks with expected results, known issues and how to
  report. The manual test plan's setup now names the merged VSIX and the
  fixture vault's path, and its image and footnote steps describe the
  Obsidian 1.13–1.14 behaviour (an image click selects; the inspector is
  the ⤢ button; Insert Footnote opens the popover).

## Cursor froze after Open Settings: the Settings editor sent back as JSON — 2026-10-18

Full Cursor runs of the real-editor suite failed about half the time from
the Settings spec on. Bisecting showed the build from before the latest
changes failed the same way, so the cause was older. Diagnostics added to
the palette helper for a few runs (not committed) showed that after Enter on
**Markdown Workshop: Open Settings** the Settings editor did open, but the
window's heap grew from 329 MB to 594 MB and the palette stayed up. Cursor's
own log said `[RendererPing] window 1 blocked for ~15002ms`, then 25 s and
75 s, in each failing run and in no passing one. Its freeze report carried
the stack: `JSON.stringify` in `serializeReplyOK`, the window serialising a
reply to the extension host.

`workbench.action.openSettings` returns the Settings editor it opened. Run
from an extension, that return value goes back to the extension host, and
the window turns the whole editor object graph into JSON first (Cursor
catches the eventual error and sends `null`), which took 15–75 s on a
long-running window. Both products now open the Settings editor through
`runCommands`, which runs the command inside the window and returns
nothing (`settings-editor.ts` in each product's host). A repository test
keeps any other source from running the Settings commands directly. The
other window commands the extension runs (`_workbench.open`, `openWith`,
`diff`, focus, Zen Mode) were checked in Cursor's code and return nothing.

Validation: `pnpm check` green (Markdown 1902, PDF 385 unit tests); four
full Cursor Markdown runs 23/23 each, with no freeze in Cursor's log
(before the fix, two of the three diagnostic runs froze). With the fix:
Cursor PDF 25 (1 skipped), VS Code Markdown 23/23, VS Code PDF 25 (1
skipped).

## Fixes from the owner's Cursor trial — 2026-10-18

Computer-use testing in the owner's Cursor (Vim on), the owner's reports and
the logs of their remote vault turned up these; each has its own commit.

- **No space above line 1**, the owner's choice over Obsidian's 32px top
  margin: `--file-margin-top: 0px`, and a heading on line 1 drops its padding
  in the text and in its line number (`is-first-line`).
- **The vault index saves one write at a time.** The remote vault logged
  "Could not save the vault index" about twenty times in two days: a
  debounced save started before the last one finished, and both renamed the
  same `.json.tmp`. Saves now queue behind the one in progress.
- **Blame is drawn in a layer above the text.** As an inline widget it took a
  heading's size, wrapped under long lines and pushed the text down, and sat
  under the Vim caret on empty lines. Now it sits after the end of the line's
  last row, centred on it, in one small UI type, uses the room to the
  editor's edge and is left out when under ten ems fit; clicks reach the
  text and hovering is found by position.
- **The table cell being edited has a glow, not a fill**, so text selected in
  it shows. Obsidian 1.14.4 draws nothing on that cell and tints a range of
  cells with an accent outline (`docs/obsidian-measurements/tables/cell-selection.mjs`);
  ranges keep their fill here, the glow is the owner's choice.
- **The PDF status bar keeps page and zoom** in a crowded Cursor bar, and the
  zoom buttons no longer move when the zoom label changes width.
- **Tags follow Obsidian 1.14.4's grammar**, measured over every BMP character
  and 355 contexts: `#0~#11`, `!!#0000ff` and `(#a)` are not tags, CJK
  punctuation stays inside one. Frontmatter tags are trimmed first, and tag
  suggestions open where Obsidian's list does.
- **A note's tab closes after Cursor's Preview | Markdown switch.** Reclaim
  took the tab that was already there for one arriving, and Cursor can
  replace tab objects without an event; reclaim now judges a new tab once,
  when it first becomes active, and finds tabs again by column, kind and note.

Validation: `pnpm check` green (Markdown 1932, PDF 390 unit tests); browser
suites Markdown 284 and PDF 174. The blame overlay and table glow were
checked in Chromium screenshots and the tab fix in real Cursor; the rest
still needs a pass in the owner's Cursor.

## Grok Bot's list: Vim input, the handoff's bugs, and reading services — 2026-10-18

The owner (through Grok Bot) asked to finish the two open tasks: the
architecture pass and verifying Markdown Workshop against Obsidian. The
handoff's list of known bugs, and a Vim input comparison for the owner's
report of "a lot of bugs when inputting in Vim mode":

- **Reading services after a plugin stops** (architecture). Stopping a
  plugin marks its context stopped, then releases its effects last-first;
  each editor extension released reconfigures the editor, which updates the
  extensions released after it. The tables plugin's Vim entry read `ctx.vim`
  through a getter on every update, so a restart (an optional service
  arriving late) crashed it with "Disposed: tables is stopped". Plugins now
  read services once, in `apply` (the tables environment, Vim's block motion,
  the editor's selection report); the core README states the rule.
- **RPC errors named by their code**: a timeout logged as `Error: ready`; it
  now reads `Timeout: no reply to ready within 10000 ms`, and an RpcError
  thrown by a handler arrives with its code and message once.
- **A display formula clicked while Vim is in visual mode** (after a click
  selected an inline formula) stayed rendered until a second click: Vim's
  visual freeze held the old selection. A selection made by the mouse now
  moves the freeze, in the same transaction.
- **List continuation lines** (`Links.md` line 14) hang under the item's
  text, as measured in Obsidian (OBSIDIAN_LAYOUT.md).
- **Reclaim at startup**: notes the window restored as text are reclaimed
  when the extension starts (`adoptOpenTabs`), by the same policy.
- **Vim input, compared with Obsidian 1.14.4** (Vim on, 76 cases typed in
  both editors; PARITY.md): 72 match. Fixed on the way: `u` left the caret
  after a line's last character (the native undo arrives after Vim placed
  it); Enter in a code block dropped the line's indentation (the parser
  lacked lang-markdown's "no indentation" rule, Vim or not); deleting a
  numbered list's first item renumbered from the next (Obsidian keeps the
  start: `1.` stays `1.`, `3.` stays `3.`); a line right under a table
  became a table row and was rewritten as `| below |` when the table was
  edited (Obsidian's row rule is now the parser's).

The architecture pass is complete: one plugin definition in the core, host
services behind interfaces with fakes for tests, every source file within
the size limits (seven reviewed lint exceptions, none for size), and the
rule for reading services written down.

Validation: `pnpm check` green (core 76, agents 47, Markdown 1,947, PDF 390
unit tests); Markdown browser suite 284/284. Not run: the real-editor suites
(`pnpm test:vscode`), whose windows take the owner's focus.

## Host GUI: image inspector keyboard zoom — 2026-10-19

Zoom keys now bubble to the inspector dialog, so `+`, `=`, `-`, `0` and `1`
work after a toolbar button takes focus. Wheel zoom and panning stay on the
image area; Escape, Enter and other control keys keep their existing handlers.
A unit test exercises dialog zoom, modifier passthrough and listener disposal.

Validation: image unit tests 2/2, including a regression that failed with the
old area-only listener.

## Host GUI: footnote insertion preserves headings — 2026-10-19

Insert Footnote recognizes parsed ATX and Setext heading lines and puts the
reference in a new paragraph after the whole heading. Its text and outline
entry stay intact, including closing ATX marks and multiline Setext titles.
Ordinary insertion still keeps selected text, chooses an unused label and adds
the definition at EOF in the same transaction. The popover's reference offset
follows the relocated marker. Code containing heading-like text stays ordinary.

Validation: footnote unit tests 4/4; caret offsets over four heading forms,
EOF, selected heading text, numbering, outline preservation and fenced code.

## Host GUI: nested bold and highlight syntax — 2026-10-19

Reproduced the screenshot's actual cause: after highlighting part of a word
that was made bold, `sent**==🔴ence==**note` parsed the highlight but not the
strong emphasis. Its `**` were plain text, so moving the caret could never
hide them. Highlight markers and the colour emoji now count as transparent
for surrounding asterisk-emphasis flanking. The syntax tree and HTML renderer
share that rule; normal emphasis still uses the original parsers. No display
shim or rewrite of the document is used.

Validation: Live Preview and formatting units 64/64. Regression coverage runs
Bold then Red Highlight, leaves the caret after a footnote, checks all six
colours and HTML agreement, keeps caret-inside markers faint, and verifies
inline decorations hide syntax after Vim visual reveal thaws.

## Host GUI: Cursor Chat/Edit keys with Vim — 2026-10-19

Cursor's bridge explicitly runs Chat/Edit for Cmd/Ctrl+L and Cmd/Ctrl+K
before Vim and note keys, including empty selections. The former empty-Chat
branch returned handled, which made CodeMirror cancel the key without opening
Cursor. Chat now opens directly with no selection or clipboard modification;
Edit mirrors a flushed, version-checked caret with CRLF coordinate mapping.
The bridge's host bindings no longer require a selection. Insert Link and
Vim's Ctrl+K consumer exclude Cursor in their `when` clauses; other Vim chords
retain their bindings, and macOS Control stays separate from Command.

Validation: Cursor bridge and Vim key-routing units 53/53, covering platform
modifiers, empty Chat/Edit, command priority and existing handoff revalidation.
Commands in tests use in-memory fakes; no agent message is sent.

## Host GUI: callout disclosure keeps source editing explicit — 2026-10-19

Callouts use button-only source reveal and guard clicks in the adjacent margin.
Title/chevron clicks toggle disclosure without arming click-to-edit; body and
padding clicks keep the preview rendered. Edit still selects the source, and
keyboard caret reveal remains available. A default-closed callout stays closed
until opened; per-panel disclosure memory retains the user's choice.

Validation: callout units 5/5: insertion, default-closed memory across renders,
title/chevron toggling, listener disposal, source reveal only through Edit, and
existing view-state transfer.

## Inline math on a list item's first line renders again — 2026-10-18

Found while testing the public Codespaces demo: `- a **query** $q$: …` and
`1. Fit a **reward model** $r(x, y)$ …` showed nothing where the formula
should be, while the same math on the item's continuation line, or in a
paragraph, rendered. The parse tree and the MathJax SVG were both correct.

List lines hang their wrapped text with a negative `text-indent` (minus the
marker and nesting width). `.math-placeholder`, the inline-block MathJax
output lives in, inherited it: the formula was drawn that far to the left,
over the marker or the preceding words, and its box shrank by the same
amount, to zero for a formula narrower than the hang (`$q$` under a bullet).
`mjx-container` already reset `text-indent`, one level too deep. The
placeholder now resets it too. A probe of the other inline constructs on
list lines (inline code, tags, highlights, links, wikilinks, `<kbd>`,
footnote references, block IDs, task checkboxes) found no other inline-block
inheriting the hang. A unit test pins the reset against the list line's
hanging indent.

Validation: reproduced and checked in the browser harness (bullet, task,
numbered and nested items); `pnpm check` green.

## Math loads the font's dynamic glyph files offline — 2026-10-18

Found while testing the public Codespaces demo: `\mathbb{R}` and
`\mathbb{E}` showed as errors ("dynamic file 'double-struck' failed to
load"). MathJax 4's newcm font keeps many glyphs out of the font itself, in
40 dynamic files MathJax asks for through `mathjax.asyncLoad` on first use.
`mathjax.ts` set no loader, so each request failed. The failure sticks for the
session, and the formula either errors or quietly falls back.

A probe typeset each of the 985 macros and delimiters and every environment
of the configured TeX packages in a fresh MathJax document, and recorded the
files each one asked for:

| Dynamic file                                                 | Reached by                                                                                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `double-struck`                                              | `\mathbb`, `\Bbb`, `\Bbbk`, `\symbb`, Unicode ℝ ℕ ℤ ℚ ℂ                                                             |
| `fraktur`                                                    | `\mathfrak`, `\frak`, `\Re`, `\Im`, `\mathbffrak`, `\symfrak`                                                       |
| `script`                                                     | `\mathscr`, `\ell`, `\wp`, `\mathbfscr`, `\symscr`                                                                  |
| `calligraphic`                                               | `\mathcal`, `\mathbfcal`, `\symcal`: no error, but an italic letter drawn instead                                   |
| `sans-serif`                                                 | `\mathsf`, `\sf`, `\textsf` and their bold and italic forms                                                         |
| `monospace`                                                  | `\mathtt`, `\tt`, `\texttt`                                                                                         |
| `math`                                                       | 40 AMS relations and operators: `\perp`, `\triangleq`, `\lll`, `\Subset`, `\multimap`, `\pitchfork`, `\barwedge`, … |
| `arrows`                                                     | `\leadsto`, `\rightsquigarrow`, `\Lsh`, `\Rsh`, stretchy `\xhookrightarrow` and the `\x…harpoon…` arrows, typed ⇝   |
| `shapes`                                                     | `\checkmark`, `\bigstar`, `\maltese`, the card suits, `\flat` `\natural` `\sharp`, `\diagup` `\diagdown`            |
| `symbols-b-i`                                                | `\yen`, `\circledR`                                                                                                 |
| `greek`                                                      | `\digamma`, polytonic Greek in `\text`                                                                              |
| `latin`, `latin-b`, `latin-i`, `monospace-l`, `sans-serif-r` | accented letters in `\text`, `\textbf`, `\textit`, `\texttt`, `\textsf`: no error, but drawn in a system font       |
| `cyrillic`, `hebrew`                                         | Cyrillic and Hebrew in `\text`                                                                                      |

The other 22 files (accents, symbols, variants, sans-serif Greek and
Cyrillic, more Latin sets, phonetics, Arabic math letters, Braille, Cherokee,
Devanagari, the PUA) are reached only by typing their characters. `fonts.ts` now maps every
file the font declares to a dynamic `import()` of its CommonJS build. That is
the font class the SVG output already registers glyphs with; the ESM build
would bring a second copy of the font. Each file is its own chunk of the
webview bundle and loads only when a formula needs it. In Chromium,
`\mathbb{R}`, `\ell_2`, `\mathcal{L}` and `a \perp b` fetched only
`double-struck`, `script`, `calligraphic` and `math`. The font package is
now a direct dependency, pinned to the version `@mathjax/src` uses.

Cost: the 40 chunks are 10 MB minified, about 3.1 MB in the VSIX (6.5 MB
before). Bundling only the 11 files TeX commands reach would be about
0.75 MB, but the rest would then need empty stand-ins so that their
characters fall back to a system font instead of failing the formula.

Unit tests check that every dynamic file the font declares loads from the
bundle and registers its glyphs, that other paths are refused, and that 12
formulas typeset with their own glyphs through the loader. Removing the
loader or one table entry fails them.

Validation: `pnpm check` green (Markdown 1906 unit tests) with
`MARKDOWN_WORKBENCH_TEST_CONCURRENCY=1`. The first run, at a load average of
about 370 from other sessions, had two diff and rows fuzz probes hit their
20 s limit; they passed when re-run alone. Checked in the browser harness,
and with the production `mathjax` chunk imported as an ES module in Chromium.
`third-party-notices --check` passes after a production build.

## Host GUI: Cursor Edit retry uses the focused text editor — 2026-10-18

After the native handoff is shown and confirmed, the Edit retry now calls
Cursor without a target. Passing `overrideUri` again made Cursor force-reload
the note through `workbench.editorAssociations`, reopening Lumière without a
code-editor model. The retry uses the active text editor and the selection
already set by `showTextDocument`. The optimistic override-only attempt keeps
its URI and range; handoff, reclaim, Chat and failure cleanup are unchanged.

The host fixture records each Edit call's argument array, including an empty
array for the retry. Regressions check the argument-free retry on success and
silent failure, the first attempt's URI, and two failed Edit calls before
dismissal and Chat fallback. The success regression failed before the fix.
The captured URI and selection share one parameter so `runEdit` meets the
four-parameter limit; no compatibility overload was added.

Validation: Cursor bridge units 52/52. Host GUI Ctrl+K remains unverified;
no Host GUI retest was performed.

## Host GUI: Cursor Edit mirror cleanup — 2026-10-18

Cursor returns the Cmd-K prompt-bar id when Edit opens. Promoting the handoff
lease then returning left the raw Markdown mirror leased until Ctrl+W, even
after closing the Edit X. Both verified success paths now arm a one-shot
Edit-end watcher; its callback releases that token and best-effort dismisses
the mirror. Failure still abandons immediately. A replacement Edit cancels the
old watcher and releases its token; bridge shutdown disposes watchers. Chat's
lease lifetime and Path B's argument-free Edit invocation stay unchanged.

Cursor exposes no public prompt-removal/completion event or readable context
key. The native watcher uses tab/editor hard ends and, after 500 ms of grace,
an anchored visible-line capacity increase sustained across 250 ms samples.
It never polls commands. Scrolling, document changes and split ranges are
ambiguous and restart inference. Short notes, early closes and chrome without
range changes may require leaving/closing text; resizing/other view zones can
cause false positives. Submitted diffs cannot be identified conclusively via
the public API. Host GUI retesting remains outstanding and outside this task.

Validation: focused units green (cursor-bridge 59/59, handoff-host 73/73,
reclaim 25/25). `pnpm check` green (core/root 76, agents 47, Markdown 1,992,
PDF 393 units); browser suites Markdown 284/284 and PDF 173/173; isolated
VS Code 1.142.0 suites Markdown 23/23 and PDF 25 passed, 1 existing performance
skip, on a private Xvfb display. Checks used local Node 22.16.0: the initial
Node 20 run passed all Markdown units but could not expand the PDF suite's
quoted glob; the complete check passed after switching runtimes. No push or
live Cursor extension refresh was performed.

## Host GUI: Cursor Edit mirror focus-return cleanup — 2026-10-18

Host GUI retesting of `a2674292` passed Ctrl+K opening Edit but failed mirror
dismissal after both X and Esc on the 46-line Formatting.md. Capacity alone
never supplied a completion signal. The watcher now arms a focus cycle when
`activeTextEditor` is undefined while the mirror tab remains active after
500 ms of grace; returning to the mirror text editor ends that handoff. It
waits while focus remains absent and ignores opening transitions during grace.
Last-tab closure and active-tab/editor departure remain hard end signals,
including a tab switch before the editor snapshot catches up.

Capacity is a backup: one returned visible source line at either anchored edge
must persist for 250 ms. Split ranges no longer disable it; their visible lines
exclude gaps and overlapping lines count once. The watcher invokes no commands.
Path B still invokes Edit without overrides after show. `openCursorEdit` now
returns the actual nonempty prompt id instead of collapsing it to `"edit"`;
failure still abandons the mirror without arming cleanup.

A context-key-gated view is deferred because public visibility events require
an actually visible view: hiding/collapsing it prevents a reliable signal, while
showing it risks sidebar UI changes. Focus cycles can misidentify clicking back
into the mirror as dismissal, and hosts that keep an active editor throughout
prompt focus can still miss short-note cleanup. Closes during grace and pending
inline diffs remain ambiguous. Host GUI retesting is required; none was run.

Validation: focused units green (cursor-bridge 60/60, handoff-host 82/82,
reclaim 25/25), including unchanged visible ranges on a 46-line note, event and
poll focus cycles, grace, sustained split-range growth, and one-shot disposal.
`pnpm check` passed (2,518 units: core/root 76, agents 47, Markdown 2,002,
PDF 393; formatting, lint, typechecks and contributions). Browser suites passed
(Markdown 284/284, PDF 173/173). Isolated VS Code 1.142.0 suites passed
(Markdown 23/23, PDF 25 passed, 1 existing performance skip), on a private Xvfb
display. Checks ran sequentially with Node 22.16.0 and unit concurrency limited
to one. No push or Host GUI retest was performed.

## Host GUI: Cursor Edit mirror prompt when-probe — 2026-10-18

Host GUI retesting of `948af6b1` also failed X/Esc dismissal: the native
Markdown editor stayed active throughout the prompt, so its focus cycle never
armed. Together with the earlier capacity failure on the 46-line Formatting.md,
this supersedes both heuristics as Edit-end signals.

The bridge now registers an empty Explorer tree named **·** through injected
`views`. Its workbench-scoped contribution evaluates
`(editcontextbarcursor || editorHasPromptBar) && lumiere.markdown.editPromptArmed`.
Verified Edit success registers the watcher and sets the armed context. Seeing
the probe visible then hidden invokes the existing one-shot abandon path,
releasing that handoff's lease and dismissing its mirror even if the active
editor and visible ranges never change. This primary signal has no opening
grace. Tab/editor departure remains a hard backup with the existing 500 ms
grace and 250 ms poll. Focus-return and capacity inference are removed.

Probe ownership clears on completion, replacement and shutdown; failures do
not arm. Multiple live handoffs share the window context until the last owner
releases it. The watcher calls no commands, reads no private context-key API,
and never opens/closes/toggles Edit to detect completion. Path B still calls
Edit without arguments after showing the focused native editor.

The tree is never revealed or focused and has no roots, but an empty Explorer
section can flash or shift neighboring sections. Hiding Explorer or collapsing
the probe can imitate removal or prevent observing prompt-open; tab/editor
cleanup remains available. Context keys are window-scoped and cannot establish
per-URI prompt ownership or submitted inline-diff settlement. Host GUI retest
is required; none was run and no GUI PASS is claimed.

Validation: focused Cursor bridge 64/64, handoff-host 78/78, reclaim 25/25 and
contribution parity 7/7 passed. Coverage drives visible-to-hidden with an
unchanged native editor and 46 visible lines, closure inside opening grace,
initially hidden/visible probes, focus and viewport changes while open,
one-shot cancellation, context ownership, replacement, failure and shutdown.
`pnpm check` passed (2,518 units: core/root 76, agents 47, Markdown 2,002,
PDF 393; formatting, lint, typechecks and contributions), with Node 22.16.0 and
unit concurrency limited to one. Browser suites passed (Markdown 284/284,
PDF 173/173). The isolated VS Code run passed 22/23 Markdown scenarios; the
unchanged rendered Git diff Source Control takeover test timed out at
`test/vscode/git-diff-editor.spec.ts:92`. Its focused retry failed identically
on this patch and on the previous `948af6b1` VSIX, whose bundle hash matches
the earlier Host GUI handoff. No Git diff source or test was changed. The
separately run PDF native suite passed 25 tests with 1 existing performance
skip. All suites ran sequentially;
native runs used VS Code 1.142.0, private Xvfb displays and isolated profiles.
The required focused suites are green; the baseline-reproduced native failure
remains explicitly outstanding. No push is authorized or performed.

## Host GUI: Cursor Edit mirror status-bar dismiss — 2026-10-19

Three Host GUI auto-detect approaches failed to dismiss the Ctrl+K Edit mirror
after X/Esc (capacity, focus-cycle, when-probe). Cursor Edit Selection does not
expose a public end event; the Explorer when-probe keys may never become
visibly true. Product decision: stop relying on those signals as primary.

Verified Edit success now shows a left status-bar item
(`$(markdown) Return to Lumière`) bound to
`lumiere.markdown.cursorBridge.dismissEditMirror`. Click runs the existing
abandon path (release lease + dismiss mirror). Hide/dispose on abandon,
replacement, shutdown, or failed Edit. Tab/editor departure remains the hard
auto backup. The when-probe stays optional and is not required for dismiss.
Path B still invokes Edit with no `overrideUri` after show. When dismiss closes
the sole mirror tab (no Live Preview sibling), it reopens Lumière via
`vscode.openWith`.

X/Esc alone may still leave the mirror until status-bar click or tab leave —
documented and acceptable. Ctrl+K Edit and Ctrl+L must not regress. No Host GUI
retest or push in this task; VSIX install prepares parent retest.

## Host GUI S3: highlight suggestions wrap the following word — 2026-10-18

Accepting Default or a colour after typed `==` now wraps the word starting at
the caret, closing before surrounding formatting. Bold then `==` then Red
produces `**==🔴hard==**` immediately. Existing closing `==` are reused; with
no following word, the empty pair and caret placement stay the same. Local
suggestions build an acceptance transaction from the current state and mapped
completion range instead of fixed insert/caret fields. The existing Tab guard
and colour-toggle commands are unchanged.

Validation: focused formatting/highlight, nested Live Preview, inline reveal,
rendering, formatting-key and suggestion units passed 71/71. The S3 regression
accepts the actual local completion, moves to a heading, and checks hidden
`**`/`==`/emoji plus bold and red-highlight decorations. Coverage includes
Default and all six colours, existing closers, Unicode words, EOF, whitespace,
punctuation and acceptance against the current document. The requested
`test/unit/livePreview/inline*.test.ts` glob matches no files (0 tests).
Changed-file Prettier checks, repository lint and Git whitespace checks pass.
`pnpm check` stops on the baseline formatting of the unchanged
`test/browser/math-vim-click.spec.ts`. Separately, `pnpm typecheck` passes all
changed source projects, then fails on the unchanged optional-property type
error at `test/unit/cursor-bridge/host.test.ts:210`; PDF typechecking is not
reached. Browser/native suites and Host GUI retest were not run for this
focused fix. No push; the R7 plan records the local commit, package/install
verification and exact parent-computerUse retest steps.

## Smooth scrolling through Mermaid notes — 2026-10-26

The owner found scrolling through notes with Mermaid diagrams still bad
after #389, #392, #396, #398 and #401. Measured first, with a new probe
(`pnpm measure:scroll`, test/perf) on a generated note (40 sections, a
Mermaid diagram of one of seven kinds in each, and math, tables, images,
callouts and code): headless Chromium at 1280×900, scrolled by a fast
wheel, trackpad flicks, reading bursts, Vim Ctrl+D and `j` held, PageDown
held and with pauses, and a scrollbar drag. It records frame times, long
animation frames with their scripts, wheel and key input latency, layout
shifts, and how long diagrams stay blank on screen. Obsidian 1.14.4 was
studied with REA as a behaviour reference (notes in the session's shared
folder); no code was taken.

Frame rates were already 60 fps at full CPU speed; what was bad was
visual, and found in this order:

1. Mermaid drew a diagram only once it was on screen and scrolling had
   stopped for 80 ms (#389, #396). While scrolling, 92% of frames showed
   Mermaid source in place of a diagram, and each diagram then changed
   height under the reader when it drew. Obsidian draws as soon as
   CodeMirror mounts the widget (the viewport plus about a screen); so does
   `diagrams/mount-queue.ts` now: one at a time, a frame apart, nearest the
   window first, a diagram scrolled past before its turn taken up when its
   block mounts again (`mw-render-remount`, from MarkdownBlock).
2. The pending diagram's reserved height was dropped as soon as the
   placeholder source's highlighting asked for a measure, and the block's
   ResizeObserver recorded the reserve as its height. Fence processors now
   mark unfinished elements `data-render-pending` (render/api.ts); a block
   keeps its reserve, and records no height, until none is left, and
   drops a reserve it still holds when it comes back drawn.
3. The reserve was guessed as 48 px plus 72 px a source line, up to four
   times off (a class diagram drawing at 390 px reserved 1560 px).
   `webview/ui/mermaid-height.ts` guesses from the diagram's structure,
   within 25% of the drawn height on 15 diagrams at two widths.
4. Two listeners on the whole editor could cancel wheel events (the scroll
   restore's domEventHandlers and the jump recorder's capture listener), so
   each wheel gesture waited for the main thread. They are passive now.
5. MarkdownBlock, note embeds and tables read layout while CodeMirror
   built and dropped them (clientWidth in toDOM, getBoundingClientRect in
   destroy), one forced layout per block; the reads were redundant.

Before and after (medians of 3 alternating runs of main at abc28d08 and
this branch, 1x CPU; the machine was shared with other sessions, so frame
timings vary about ±25% between runs, counts much less):

| Scenario                      | Blank-diagram frames | Layout shift | Wheel input p50 |
| ----------------------------- | -------------------- | ------------ | --------------- |
| Fast wheel                    | 92% → 0%             | 6.1 → 1.2    | 34 → 19 ms      |
| Trackpad flicks               | 91% → 0%             | 5.0 → 0.6    | 34 → 17 ms      |
| Reading bursts                | 13% → 0%             | 4.3 → 1.2    | 34 → 17 ms      |
| Vim Ctrl+D held               | 23% → 3%             | 1.3 → 1.2    |                 |
| Vim `j` held                  | 49% → 0%             | 9.2 → 7.8    |                 |
| PageDown with pauses (2 runs) | 20% → 1.5%           | 10.8 → 4.3   |                 |
| PageDown held, 30/s           | 31% → 13%            | 1.5 → 8.9    |                 |
| Scrollbar drag                | 71% → 35%            | 0.2 → 0.2    |                 |

Holding `j` no longer has a 317 ms frame (worst 33 ms). A diagram on
screen draws within about 20 ms instead of 180 ms. Holding PageDown at
key-repeat speed now draws diagrams while paging, more than Mermaid can
keep a page ahead of, so they move the text as they draw; before they
stayed as source until the key was let go. At 4x CPU slowdown the cost of
drawing during the scroll shows: about twice the frames over 50 ms in a
fast wheel scroll (12 → 24), work that main did after the scroll stopped;
PageDown's long-frame blocking fell from 1105 to 242 ms.

Not changed: Mermaid still runs on the main thread (it measures text in
the DOM); the tables' and sticky headings' wheel listeners still cancel
wheel events over them; a fresh screen of blocks after a jump still costs
50–140 ms at 4x. `pnpm check` and `pnpm test:browser` pass; the real
VS Code suite was not run (it opens VS Code windows on the owner's Mac).

## Scroll stability in VS Code and Cursor — 2026-10-26

The owner still found scrolling bad after #389–#408 and #405 and asked for
the extension's scroll stability first, with Grok Bot's PRs reviewed and
design problems fixed. Three reviews of #389/#396, #392/#401 and
#398/#408, and one of #405, found the causes below; this branch takes in
#405 and fixes them, each with a unit test.

Measured in a real VS Code 1.142 and Cursor with a Playwright probe
(`test/vscode/scroll-stability.spec.ts`, left in #410's commits, not in
the repo): a 40-section note with a Mermaid diagram, a formula, a table,
a callout, an image and code in each, flicked straight after opening,
stepped down, flicked, jumped to 75% and read upward. It also lists the
wheel and touch listeners between the editor's scroller and the window
that are not passive (Chromium waits on the page for the first event of
each gesture past one).

|                                        | main (401a299c)                   | this branch  |
| -------------------------------------- | --------------------------------- | ------------ |
| Blocking wheel/touch listeners         | 2 (jump recorder, restore cancel) | 0            |
| Flick right after opening, worst frame | 125 ms VS Code, 151 ms Cursor     | 18 ms, 33 ms |
| Frames over 50 ms in that flick        | 1, 4                              | 0, 0         |
| Text moved after a far jump            | 0 (213 px midway)                 | 0            |
| Text moved stepping down or reading up | 0                                 | 0            |

Fixed, in the order of the commits:

1. A block rendered while CodeMirror built it, before it was in the page,
   kept its reserved height for good (a one-line formula: a 110 px gap),
   and the gap was then remembered as its height. Every mount now asks to
   release the reserve at CodeMirror's next measure, which also ends a
   forced layout per drawn diagram.
2. Block heights were remembered as the largest ever seen and the guess
   from the source lifted any smaller one; the latest painted height now
   wins, and a block holding its reserve records none.
3. Cleanup kept on the widget that built an element was lost when an edit
   above made CodeMirror destroy it through an equal widget (blocks,
   inline renders, footnotes, tasks); it is kept by element now.
4. Each block copied its HTML into a string cache on every measure, read
   almost never; removed. The block pool alone keeps finished blocks.
5. Mermaid drew the diagram nearest the window first, above or below;
   while the reader scrolls, diagrams behind them now wait until the
   scroll stops, measured from the note's scroller.
6. A rendered block across the top edge that resized moved all the text
   below it (CodeMirror holds the block's top, off screen): 213 px after a
   far jump in VS Code. The editor now holds its bottom instead
   (`editor/keep-below-still.ts`), standing aside while a restored
   position is pinned.
7. Restoring a position: the pin ended only on input over the text, so a
   wheel over the readable-width margin or the scrollbar snapped back; and
   the pin and CodeMirror both undid growth above the line, which left a
   reopened note a whole image past its saved line. Both fixed.
8. Live Preview parsed the whole note inside a scroll update once the
   viewport passed its first 10,000 characters (a 139–146 ms task on a
   1 MB note, 55 ms at 300 KB); the parse now resumes to the viewport and
   finishes in idle slices, and heading folds use a partial tree.
9. Tables: the wheel forwarder and its dead motion state are gone; a
   mostly vertical diagonal wheel over a wide table scrolls the note; the
   sticky horizontal scrollbar is CSS, not a frame of layout per table;
   focus in the note leaves an off-screen table; a retained cell no longer
   takes focus from the find bar; the caret at a cell's end is not clipped.
10. Comments citing Obsidian's minified names (`RW`) and internals were
    reworded; four caches share one least-recently-used map.

The owner chose to keep only unit tests: the new browser and real-VS Code
tests written while fixing these (block reserve, straddling block, restore
under a wheel, cell caret, the 1 MB parse, table focus, diagonal wheel and
sticky bar, and the VS Code scroll probe) were dropped. Existing browser
tests that pinned removed behaviour (the table wheel forwarder, heights
that only grew) were updated.

Left for later: rendering still runs inside CodeMirror's update when a
block mounts (#392), and a listener returning a promise silently makes it
asynchronous again (the event bus's `sync` tag); embeds keep a second
resource cache, and neither is invalidated when a file changes; publishing
a new tree re-indexes the whole note; the note is parsed twice (Live
Preview and CodeMirror's language); a far jump in a huge note before the
background parse ends still parses to the viewport at once.

## Remove the community plugin PoC — 2026-10-27

The owner removed the Obsidian community plugin proof of concept (#385,
#387), its marketplace (#388) and the prompt that asked whether a vault's
plugins may run (2c3b3de2), after measuring what it cost:

- It ran in every note's webview. In the owner's trusted vault each open
  loaded 8.3 MB of plugin code (Excalidraw, Dataview, PDF++, obsidian-git)
  and read all 4,041 notes for it, over SSH on their CVM.
- Its panel host was in `CRITICAL_PANEL_HOSTS`, so a note's `ready` waited
  for it before showing any text.
- Its vault mirror sent each open note the whole file list on every vault
  change. With OKF's rescans (fixed separately), this kept the extension
  host busy 22.2 s of a 24 s run in a 107,654-file vault.

The vault settings reader from #83 stays (`plugins/obsidianCompat`: the
Obsidian config folder, property types and app settings), as does its
switch and `configFolder` setting. The webview feature list goes back to
`features` alone: no workbench feature has a webview surface. The
marketplace command and setting leave `package.json`. Obsidian community
plugins are listed as not implemented in `CAPABILITIES.md`.

## Opening notes in a large vault — 2026-10-27

The owner found opening notes slow on their CVM (Cursor over Remote-SSH).
The CVM's Lumière logs showed the extension host not answering webviews
for over 10 s: `ready`, `unresolved` (up to 503 timeouts in one minute),
`knownNotes` and Git `baseline` timed out, and one open failed outright
("Editor bootstrap failed"). The owner's vault is a code repository with
notes in it: about 126,000 files in 19,900 folders, 4,041 notes, and a
3.2 GB Git history.

Measured in Cursor 3.27 with a disposable vault of the same shape
(107,654 files, 4,003 notes, in Git) and a CPU profile of the extension
host while three notes opened: the host was busy 22.2 s of about 24 s.
Two listeners did work proportional to every file for every note the
vault indexed (it changes once per indexed note):

1. The community plugin PoC (#385, #387) sent each open note's webview
   the whole file list on every vault change and read every note on each
   open. The owner chose to remove the PoC and the marketplace; that is
   its own change.
2. OKF bundle detection re-read every file on each vault change. It now
   follows changes once they settle (300 ms); the end of an indexing pass
   still refreshes at once. Unit test: a burst of 500 changes reads the
   file list once.

With a fix for both, the same run kept the host busy 2.0 s.

Measuring also showed that Cursor holds each new webview frame for 1 s
while Playwright is attached over CDP; timings were taken without it.

## Keep the text editor the reader chose — 2026-10-27

The owner reported that opening a note in the built-in text editor in
Cursor switched it back to Lumière. Reclaim (`host/reclaim.ts`, on by
default in Cursor) moved every associated note that landed in the text
editor back, including a switch in place (**Reopen Editor With… › Text
Editor**, Cursor's **Markdown** button). Only asking twice within 10 s
stuck, and after those 10 s a command selection in that tab (a find, go
to line, an agent's jump) moved it back too.

Reclaim now moves only what a tool opens: a new text tab (a chat link, a
review card) and a switch into Cursor's own Markdown editor. A text tab
that arrives and is not reclaimed (a switch in place, Open as Text,
asking twice) is the reader's: its note is kept as text until its last
text tab closes, also against selection reclaim and across a window
reload (workspace state). Unit tests cover the policy and the host.

Not covered: **Open With… › Text Editor** from the explorer on a closed
note opens a new text tab, which looks like a tool's and is reclaimed
once; asking again within 10 s keeps it.

## Quality checks as a merge gate — 2026-10-27

The owner asked for scroll smoothness and opening speed to become checks
every pull request passes before it merges. `pnpm test:quality`
(`test/quality`, README there) runs them; CI's `quality` job runs it, and
AGENTS.md makes `check`, `browser` and `quality` the merge gate, with a
local run when GitHub Actions cannot run.

- Scrolling, in Chromium with the real webview: no wheel or touch listener
  that is not passive anywhere in the page; text holds still while blocks
  render, after a far jump and when a block across the top edge grows; a
  flick straight after opening keeps frames short; a 1 MB note scrolls
  without long tasks.
- Opening: first paint and every feature loaded for a small note, a
  16,000-block note and a note with diagrams; and on the real host with an
  in-memory vault of 3,000 and 30,000 files, the bytes an open note receives
  per vault change, host work per change (it must not grow with the vault)
  and `ready` in the large vault.

Counts, bytes and pixels are exact; timing budgets are for the reference
machine and stretch with a measured speed factor (a fixed parse), so slower
CI runners pass and fast machines are not given slack. Proven against the
regressions they guard: a planted non-passive wheel listener and the
text-holding fix of #410 switched off both fail; `main` before #413 and
the community plugin removal fails the large-vault check (352 KB per change
with 3,000 files, 3.9 MB with 30,000) and passes with them. The real-editor
probes stay local: VS Code and Cursor cannot run in CI.

## Real-VS Code tests before merging; the three that failed — 2026-10-27

The owner found the test suites too long. `pnpm check:full`, with the
real-VS Code specs (about 5 minutes), was required before every push; it
now runs before merging, and before pushing a change to editor
integration (AGENTS.md says what counts). Every push still runs
`pnpm check` and `pnpm test:browser`.

Three real-VS Code specs had failed on `main` since 20 October:

1. `vim-caret` and `vim-caret-vscodevim` measured our caret against VS
   Code's own, but #138 made the Obsidian fat caret the default and opted
   only the browser versions of these specs into `caretStyle: "vscodevim"`.
   The real-VS Code specs now choose it too.
2. `font-size` expected Properties at the body size; #137 made them
   0.875em, as Obsidian's, and the browser version already expects that.
3. With that fixed, `font-size` found a real bug: after a live font size
   change, every line number below the Properties sheet sat 32 px off its
   line, at every size once the sheet's fixed reserve was gone. Two causes:
   - the sheet's 2rem bottom margin collapsed through its wrapper, so the
     height CodeMirror measured left it out (hidden until now by the
     reserve: a box with a min-height does not collapse its child's
     margin). The wrapper now keeps it (`display: flow-root`);
   - the reserve (#100, #139) was never released, so the sheet stayed at
     its estimated height whatever the font size: padded in smaller text,
     and in larger text grown past a height map that no longer followed.
     It is now released once CodeMirror has measured the sheet in the page.
     Unit tests cover both; the three specs pass in VS Code.

## Search match selection and sidebar — 2026-10-30

Clicking a Find in Files result opened Lumière with no selection, then the
Markdown Outline host replaced Search with Explorer. Host verification of
the proposed `customTextEditorNavigation` opt-in failed twice. A packaged
VS Code 1.144 install reports that an installed VSIX cannot use that
proposal unless it is launched in extension development or with
`--enable-proposed-api`. Search's match therefore never arrives through
the custom-editor navigation callback, and `activeTextEditor` is absent
while the custom editor resolves, so the panel opens at offsets 0, 0.
The outline host then runs `outline.removeView`,
`lumiere.markdown.outline.focus`, and
`workbench.action.focusActiveEditorGroup`.

Workspace Markdown now opens in the built-in text editor first
(`workbench.editorAssociations` value `"default"`), with
`lumiere.markdown.workspaceEditor` set. Reclaim reads the native range and
transfers it into that exact Lumière panel. A caret at offset 0 is not
treated as the match; the transfer waits for a non-empty range, then marks
the panel so the outline host leaves the Search sidebar in place. An
existing direct association, including a `*.md`-only entry or the same
entry in user settings, is migrated when the extension activates
(`workspaceContains:**/*.md`). The proposal declaration is removed.

A packaged VS Code 1.144 window started with the old direct association,
searched for `待收录的材料放这里。这些文件还不是知识库的一部分。`, and
after the click showed that sentence selected in Lumière with Search still
the sidebar. The temporary probe was removed; the shots are in
`docs/pr-screenshots/458/`.

## `sources` is a plain text property — 2026-10-30

The properties sheet no longer treats `sources` as an OKF widget. PR #426
had kept stacked source rows and opened a hidden YAML editor from a title
click. That plugin (`sourcesProperty`) is removed: no custom renderer, no
source cards, chips, disclosure, or open-link buttons. The key is reserved
as Text. A string uses the same text control as any other string. A list or
map shows its YAML text in that same control; committing it stores a string
(a one-line replacement stays indented under the key, which YAML reads as a
plain scalar).
`generated` / `verified` and other nested values are unchanged. Graph edges
from OKF `sources` rows are unchanged, because they read the note, not the
sheet.

## Mermaid Obsidian visual parity — 2026-10-30

Dark Live Preview was Mermaid's stock `theme: "dark"` palette. Obsidian
leaves Mermaid on its default palette and inverts the SVG in dark mode.
Lumière now does the same: initialize omits `theme`, `--font-mermaid` is
the editor font, and
`body:not(.vscode-light):not(.vscode-high-contrast-light)` applies
`filter: invert(100%) hue-rotate(180deg) saturate(1.25)` to the fence SVG
and to `.diagram-inspector .media-area > svg`. Appearance is no longer part
of the Mermaid cache or init key, so a light/dark toggle does not redraw.

`#445` (lightbox id rewrite) and `#446` (`useMaxWidth` map, `max-width: none`,
`overflow-x: auto`) stay. The height guess in `mermaid-height.ts` no longer
scales flowchart and sequence reserves down to the pane; those types keep
their full height. A headless editor harness measured a small flowchart at
`width="360"` inside a 911px note, and a wide one at `width="1512"` with
`max-width: none`. Host GUI verify passed; the screenshots are on the pull
request. Lightbox was outside that Host GUI pass.

## Search open paints on the match — 2026-10-30

#458 routes a Find in Files click through the text editor so the match
range survives on an installed VSIX, then reclaims that tab into Lumière.
The reclaim's reveal runs only after the webview has painted, so Lumière's
first content frame is the top of the note and the viewport then jumps to
the match. On a long note the text editor is already scrolled to the hit;
Lumière replaces it, shows line 1, and only afterwards scrolls.

The range is captured while that open is in flight and sent with the
webview's ready payload. The editor selects and centers it before the first
frame. The later reveal still runs, and finds the match already in view.
A caret at offset 0 is still not a match. The jump and the settled open
are `docs/pr-screenshots/459/02-before-lumiere-top.png` and
`06-after-long-first-paint.png` (the other files in that directory are the
plain-text `sources` shots).

## Mermaid architecture diagrams stay inside the column — 2026-10-30

Nested `flowchart` SVGs are native width (`useMaxWidth: false`), often
several thousand pixels. The fence had `overflow-x: auto`, but the SVG's
min-content width became `.cm-content`'s (a flex item, `min-width: auto`).
The fence grew to the SVG, so the overflow never scrolled. The note widened
past the pane and `#app { overflow: hidden }` cut the drawing: subgraphs
and arrows stopped at the window edge, and a later diagram sat in that same
over-wide fence (empty region beside a centred SVG). The viewBox already
held every node; staging `contain: paint` was not the clip.

The fence now has `contain: inline-size` and `max-width: 100%`, with
`overflow-y: hidden` so the horizontal scrollport does not also take the
vertical wheel. A wide SVG scrolls inside the column. A small one stays
its native size, centred. Dark mode is still the CSS invert.

## macOS Look Up in notes — 2026-11-01

Reported: a hard press on the trackpad (force click) does not look up a word
in a note or a PDF. A web page is never told a click's force: on a force
click, or a three-finger tap, Chromium reads the word under the pointer from
the DOM itself (Blink's AttributedWordAtPoint) and shows the Dictionary
popover. The known way to break it is `user-select: none` on the text, the
cause of the same bug in VS Code's editor (microsoft/vscode#85632). Probed
in the browser harness under a heading, a paragraph, bold text, a rendered
link, a list item and a quote: `caretRangeFromPoint` lands in a real text
node, nothing covers it, its `user-select` is `auto`, and the DOM under the
pointer does not change while the button is held. No Markdown-side cause
was found, so the gesture should work; whether it does in VS Code and
Cursor is for the owner to check (docs/MANUAL_TEST_PLAN.md, lookUp step 4).
The PDF side is fixed separately.

- `test/browser/look-up.spec.ts` pins those prerequisites for each kind of
  text, at rest and 300 ms into a press. Forcing `user-select: none` on
  `.cm-line` fails it. This is new browser coverage, which the testing
  policy admits only with the owner's explicit approval: it was asked for
  with this change and should be confirmed or dropped at review.
- New plugin `lookUp`, the dependable path, matching Lumière PDF: **Look
  Up** in the note's right-click menu, macOS only (`isMac`) and over the
  note's text, in group `0_agent@3` after Copy Link for Agent and Selection
  Actions; hidden from the palette. The webview half records the word when
  the menu opens (a one-word selection, else the word drawn under the
  pointer, by Unicode word boundaries, punctuation trimmed), because the
  macOS secondary click selects the word and Live Preview then reveals the
  line's Markdown and shifts the text. The host half, per note and
  deferred, re-checks the word (one word, at most 100 characters, no
  control characters), builds `dict://<encoded word>` itself and opens it
  with `navigation.external`, only when the plugin host's platform is
  `darwin`. VS Code's adapter hands any scheme to `vscode.env.openExternal`,
  as the PDF's Look Up does, so no host service changed. `needs:
["workbench"]` keeps it off outside VS Code and Cursor: host-node's menu
  has no `isMac` key, so the item could not show, and its page opens
  external links with `window.open`, untried with `dict:`.
- Unit tests: `src/plugins/lookUp/words.test.ts` (word rules, URL, checks),
  `host.test.ts` (macOS only, refused words, the request schema) and
  `manifest.test.ts` (when-clause, menu order, palette, host needs). The
  browser spec also covers the command: right-clicked words, a selected
  word, a word inside a longer selection, and nothing over empty space.
- Not verified on a Mac (this ran on Linux, headless Chromium): that
  `dict://` URLs open the Dictionary app through `navigation.external` in
  VS Code and Cursor. In a remote window the extension host is not macOS,
  so the item shows but does nothing (the plugin's README).

## Selection drags past the note's edge in VS Code (2026-11-01)

Reported: dragging a selection to the edge of the note sometimes did not
scroll, and sometimes the note shifted a little when the pointer was not at
an edge.

- Reproduced in a real VS Code window (the `test/vscode` harness driving the
  pointer): holding the pointer in CodeMirror's 6 px band scrolled, but
  carrying the drag out past the top or bottom edge, in one move or in
  steps, never did. Logging every event in the page showed why: once the
  pointer leaves the webview during a drag, the page receives nothing, not
  even `mouseleave` or the `mouseup`; `setPointerCapture` does not change
  that. CodeMirror scrolls from the pointer's position past the edge, which
  it never sees. Chromium in the browser harness delivers those events, so
  the browser suite could not show it.
- The shift: Lumière's extra motion (the `dragScrollSpeed` multiplier) ran
  at full speed on the first frame after any move into the band, so
  selecting on the last visible line moved the note by several pixels.
- `drag-scroll.ts`: when the pointer goes silent within 64 px of the top or
  bottom edge (outside CodeMirror's own band) heading for it fast enough to
  have crossed it in 80 ms, the plugin sends CodeMirror a move 16 px past
  that edge; CodeMirror's timer then scrolls and extends the selection until
  a real move arrives (the pointer is back; a move without buttons ends the
  drag as before). The extra motion ramps in over 250 ms in the band.
- Real VS Code, before → after: steps past the bottom edge 0 → about
  3,000 px/s; past the top edge 0 → the same upward; a brush of the band and
  back 0 px shift (was a jump of several pixels on the first frame); a jump
  to the middle after a fast move does not start a scroll.
- Unit tests in `drag-scroll.test.ts` cover the exit rule, the ramp, the
  synthetic move and a pointer resting near the edge. Limit: a single jump
  from the middle of the note to outside it, with no event on the way,
  carries no direction and is not scrolled; a real pointer always reports
  moves on the way.

## Table column resize from the border (2026-11-01)

Asked for: drag a table column's border to set its width, as in Obsidian.
Resizing existed (#445) but did nothing in practice: its handles were 6 px
strips inside the header cells' first line, about 8 px left of the visible
border, so a press on the border (or on any body row) went to the cell.

- `column-resize.ts` hit-tests the pointer against the columns' right
  borders (`columnEdgeAt`, 2 px either side, any row of the table). Hover
  shows `col-resize` and an accent guide down the table; a drag fixes every
  other column at its width and moves only this one. 3 px in stays the
  cell's (the right-padding and left-padding click specs).
- Widths are not saved (owner, 2026-11-02): Obsidian 1.14 has no column
  resizing for Markdown tables and keeps no widths; community plugins that
  add it keep them outside the note. #445's `<!-- lumiere-col-widths -->`
  line is gone: nothing writes or reads it, and an old one is an ordinary
  comment. Widths live in `ColumnResize` for the table's lifetime (tables
  are retained across scrolling while the note is open), repainted after
  each redraw and remapped on column insert, delete, move and duplicate.
- Tables in list items: the Obsidian table-end rule compared rows with the
  line's start, so an item's indented rows ended the table after its header
  (Lezer's GFM parser keeps them). It now reads rows from the item's margin
  (`line.basePos`; quotes are unchanged, since the widget cannot draw a
  table in a quote). `TableGrid.replace` and cell edits indent every line
  after the header like the rows, so the table stays in the item.
- Tests: `src/plugins/tables/column-widths.test.ts`,
  `test/unit/markdown/table-rows.test.ts`, and the new browser spec
  `test/browser/tables-column-resize.spec.ts` (new browser coverage: needs
  the owner's approval).

## Large notes: scrolling and typing (2026-11-02)

Asked for: faster scrolling in large Markdown notes and faster opening,
referencing Obsidian and other open source editors. Measured with scratch
Playwright scenarios over the browser harness (the real webview code in
Chromium) on an 835 KB, 30,000-line note of headings, paragraphs with marks
and links, nested lists and tasks, code, tables, callouts, footnotes and
math; CPU profiles summed by caller chain. Like Obsidian (one CodeMirror
syntax tree, decorations for the viewport only), the rule applied is that
per-screen and per-keystroke work must not grow with the note.

|                                                                  | before (ad669b4)    | after                                        |
| ---------------------------------------------------------------- | ------------------- | -------------------------------------------- |
| Reading scroll (60 px a frame): worst frame, long frames, script | 533 ms, 7, 1,016 ms | 200 ms, 1, 477 ms                            |
| Fling (300 px a frame): script                                   | 1,422 ms            | 885 ms                                       |
| Flick straight after first paint: worst frame (5 runs)           | 467–667 ms          | 100–200 ms                                   |
| Typing in the middle: per key, median                            | 166 ms              | 55 ms (about 18 ms of it the harness's host) |
| Opening: first paint, all features (median of 5)                 | 101, 164 ms         | 91, 150 ms                                   |

Fixed, by cost:

1. `decorateListItem` looked up a `ListMark` child before checking the node
   was a list item; it runs for every node the inline decorator enters, the
   document included, so every screen scanned all of the note's blocks.
2. Footnote references computed the whole note's metadata to number one
   (283 ms on the first footnote in view, again after every edit), and
   while the note was still parsing, parsed it whole (176 ms). The registry
   is now cached on its own per document, numbered from Live Preview's
   partial tree while loading, shared with the metadata and the edit
   listener (which extracted it a second time), and the listener compares
   what blocks show (labels, numbers, text), not positions, so it no longer
   redraws rendered blocks on every keystroke.
3. Table cells re-parsed DOMPurify's options on every sanitize call.
4. Plain edits (`livePreview/plain-edit.ts`): sticky scroll's section
   index, the line-number gutter classes, the footnote registry and the
   off-screen embed list each walked the whole note on every keystroke
   (about 23, 27, 28 and 14 ms). An edit that adds or removes no line break
   or block mark, keeps its line's leading marks, and leaves the same blocks
   around it in the new tree now maps them instead. Random edits (120,000
   in a one-off run, 720 in the suite) check every shortcut against a fresh
   walk; the text rules alone missed cases the tree check catches (a fence
   inside a quote, an empty list item that cannot interrupt a paragraph).

Portable checks: `viewport-cost.test.ts` counts syntax tree steps for one
screen of a note and of one four times longer; it fails without fix 1.
The other fixes have unit tests (footnote partial registry with no whole
parse, plain-edit rules and the randomized equivalence test).

Left: CodeMirror's language still parses the note a second time, in 100 ms
background slices (it yields on `isInputPending`) and 100,000 characters
past the viewport after a jump (~300 ms after opening this note, ~200 ms
after jumps); sharing one tree with Live Preview, as Obsidian does, is the
next step. Publishing the finished background parse still re-indexes the
note once (about 135 ms: block index, section headings, gutter classes).
Plugin start-up after first paint reconfigures the editor once (about
100–250 ms on a large note). Opening itself (first paint about 90 ms) was
already fast.

## Opening media over a note; dragging from a heading (2026-11-02)

Reported with screenshots:

- `code image.png` in a terminal inserted the image into the open note
  instead of opening it. The Explorer reclaim (#456) treats any pinned media
  open in a note's group, while the note was the active tab, as an Explorer
  drop without Shift (which VS Code opens that way because it disables the
  webview's pointer events during Explorer drags). A terminal `code`, Quick
  Open and a double-click open exactly the same way, and VS Code gives
  extensions nothing to tell them apart. The tab now stays open and a
  non-modal prompt asks "Add image.png to note.md as an attachment?"; only
  **Add to Note** closes it and inserts the embed. Host test with a fake
  `vscode`: `test/unit/attachments/explorer-reclaim-host.test.ts`.
- Dragging a selection from the start of a heading left out its `#`: reveal
  is frozen from the press to the release, so the marks were hidden and the
  press landed after them. `livePreview/heading-drag.ts` starts such a drag
  at the line start (Live Preview only; a click keeps the caret at the
  text; marks shown at the press, code and tags are left alone). Checked
  with a real mouse drag in the browser harness (offset 15 -> 13).
- PDF selection boxes not lining up with the text: not reproduced. In the
  browser harness the selection encloses each line's ink within 1-2 px
  horizontally (plus the font's ascent above) on a plain page, an offset
  CropBox, an offset MediaBox, device pixel ratios 1.25 and 1.5, text at the
  bottom of a 1,584 pt page and "Attention Is All You Need" (arXiv
  1706.03762). Waiting for the owner's PDF, zoom and screenshot.

## One syntax tree (2026-11-02)

Owner's choice after comparing the options: Live Preview reads CodeMirror's
syntax tree instead of parsing the note a second time (as Obsidian has one
tree). Both trees came from the same Lezer parser (the dialect in
`markdown/dialect`); what differed was the scheduling around it: Live
Preview's own (`document-parse.ts`, `document-tree.ts`, about 360 lines)
and CodeMirror's language (`@codemirror/language`'s `ParseContext` and
parse worker), which is now the only one.

- `documentTree` is CodeMirror's tree, pushed with `ensureSyntaxTree` only
  when Live Preview needs more: the first 10,000 characters before the first
  paint (CodeMirror starts with 3,000), the viewport and a margin when it
  outruns the tree (in a microtask, before the frame paints), the rest of the
  note in idle slices of up to 5 ms (CodeMirror stops 100,000 characters past
  the viewport; whole-note blocks keep the scroll height stable), and never
  less coverage after an edit than before it. A finished tree is still kept
  for readers that parse the document (`rememberParsedMarkdown`). A state
  without the Markdown language (bare unit tests) parses the document whole.
- `treeReached`: a tree can now also grow inside an edit (CodeMirror hands
  on parse progress with it) or without one (CodeMirror's worker publishes).
  The block index, the changed region and the plain-edit shortcuts look at
  the newly covered part, not only at `replaceDocumentTree`.
- The first-line frontmatter rule Live Preview's parse had moved into the
  parser CodeMirror runs (`EditorMarkdownParser` in `dialect/language.ts`),
  so CodeMirror's tree, which Source mode and the editor commands read too,
  is right after typing `---` on line 1.

Measured (browser harness, 835 KB note, three runs each, before -> after):
four scrollbar jumps, script 321-396 -> 89-101 ms, long frames 5-7 -> 2,
worst frame 67-83 -> 33-50 ms; Lezer parsing after opening 363 -> 281 ms;
reading, flinging, typing and first paint unchanged within noise. (The
"about 300 ms" estimated for CodeMirror's parse after opening was too high:
the profile filter also counted Live Preview's own parse function, also
named `work`.) Tests: `document-tree.test.ts` rewritten for the shared parse;
the randomized edit test also runs on CodeMirror's parse and checks the tree
equals a fresh parse after every edit (40,000 edits in a one-off run).

## Outline accordion: collapse only when a branch must close (2026-11-02)

Reported: the outline sometimes flickers when the reading position moves to
the next section. Cause: every change of the accordion's open path ran
`collapseAll` and then opened the path again, so VS Code painted the tree
shut (scrolled to the top) and open again. Checked in VS Code 1.144 with a
throwaway extension in an isolated profile: refreshing one tree element with
a different `collapsibleState` does not collapse it, whether the element
object is stable or new each call and with or without an `id`; only the
`collapseAll` command collapses. So a single row cannot be closed, and
`TreeHandle.collapse` (an element refresh) does nothing in VS Code.

`OutlineView` now keeps the ids of the parents it left open (`openBranches`,
unknown after a rebuild or Expand All) and runs the whole-tree collapse only
when one of them is not on the new path; otherwise it opens just the missing
parents. Moving into a section with subsections, or deeper, no longer
collapses anything; leaving a chapter still does, and still flashes. A
branch the reader opened by hand now stays open until the path leaves it.
The PDF outline follower (`pdfOutline/outline-follower.ts`) got the same
rule. Tests: `host.test.ts` (new case, one updated) and
`outline-view.test.ts` in the PDF package. The real-VS Code specs were run
before merging (#485) and passed, apart from failures that `main` had too
(fixed in #486).

## Outline accordion: review follow-ups (2026-11-03)

A review of #485 found that the open-branch model could be wrong, and so
leave branches open:

- Every edit refreshed the outline after a pause in typing, and the refresh
  forgot `openBranches`, so the next follow collapsed the whole tree: the
  outline flashed after each pause (this predates #485). VS Code keeps a row
  open across a refresh by its `TreeItem` id, so where the tree says so
  (`TreeHandle.keepsExpansion`) a refresh now keeps the model. Other hosts
  lay the tree out again from the nodes' flags and still forget it.
- Follows were not serialized: an older follow's expand, already sent, could
  land after a newer follow's collapse and leave its branch open. Follows now
  run their tree work one at a time (`oneAtATime`), a superseded one stops
  between tree calls, and the model is unknown while a follow applies it, so
  a follow after a failure lays the whole path out again.
- Turning follow off (or expandMode to all) and back forgot nothing, though
  the reader may have opened rows meanwhile; the model is now dropped.
- The "only open" shortcut applied in hosts without a native collapse-all,
  which close rows one by one without a flash; they again close the other
  rows whenever the path changes.

Tests: five new cases in `host.test.ts`, each failing on the previous code.

## Outline accordion: scroll follow no longer flashes on open-only moves (2026-11-04)

#488 stopped the typing-flash by keeping `openBranches` across a refresh when
the tree keeps expansion. Scrolling still flashed: every accordion follow
cleared `openBranches` before changing the tree, and a superseded follow
(reading-position reports arrive while an expand is in flight) left it
unknown, so the next follow ran `collapseAll` even when the path only needed
more rows open. The model is now cleared only when that follow will reset the
tree (or when it fails); an open-only follow that is superseded leaves the
previous set. PDF's follower never cleared `opened` mid-apply, so it did not
need the same change. Test: `host.test.ts` scroll-supersede case.

## Templates and daily notes (2026-11-05)

Items 16 and 17 of the Obsidian gap plan
(`obsidian-re/docs/implementation-plan.md`). Both are new host-only
workbench plugins, so they run in VS Code and in host-node through the same
`bootstrap`.

- `src/markdown/templates.ts`: pure `expandTemplate(text, { title, now,
dateFormat?, timeFormat? })` for `{{title}}`, `{{date}}`, `{{time}}`,
  `{{date:FORMAT}}` and `{{time:FORMAT}}`, plus `formatLocalDate` and
  `isSupportedDateFormat`. It reuses the Bases formatter
  (`formatWithPattern`, now exported) by shifting local time into its UTC
  fields; no date library.
- `templates` plugin: **Insert Template** quick-picks the Markdown files
  under `templates.folder` and replaces the active Lumia editor's selection
  through `hostDocuments.apply`, inside the panel's document action after a
  flush and `captureSelection`, then reveals the caret after the text.
- `dailyNotes` plugin: **Open Today's Daily Note** opens
  `folder/format(today).md`, creating it (and its folders) from the template
  when missing; **Open Previous/Next Daily Note** step through existing daily
  notes by date. Never opens on startup.
- `obsidianCompat` reads `daily-notes.json` and `templates.json` beside
  `app.json`, each with its own last-good snapshot and watcher, and seeds the
  six settings with the same precedence (explicit VS Code layers win). Date
  formats with Moment tokens Lumia cannot write are not carried over. Still
  read-only.
- Not done: the plan's "date property links to a daily note" hook
  (`properties/value-input.ts` has no resolver point to hang it on).
- Unit tests: `test/unit/templates` (expansion, listing, selection
  replacement with CRLF mapping and stale versions), `test/unit/dailyNotes`
  (paths, ordering, creation, and the commands through the plugin), and
  `test/unit/obsidianCompat` (mapping and effective settings). No browser
  coverage added.
- Review fixes (PR 510): `dailyNotes` starts with the urgent window features,
  because VS Code activates the extension for a contributed command and then
  looks the handler up, so one registered after the first panel is "not
  found" in a fresh window (`quickSwitcher`, `scratch` and the other deferred
  window features still have that gap). A daily note template is read only
  after `workspace.files.authorize` passes for its real location. A note is
  created through the new `WorkspaceFiles.createText`, which refuses an
  existing file (VS Code: a `createFile` edit with `overwrite: false`;
  host-node: `HostFiles.create` now reports whether its exclusive create
  made the file; host-web: `Mounts.create` queues creates per path, so
  overlapping calls in one page cannot both make the file), so a note made
  meanwhile is opened, not replaced. Not covered in host-web: another tab,
  another app or a sync writing the same path at the same moment, because
  its folders have no exclusive create.
  `isSupportedDateFormat` reads each run of one letter as one Moment token.
  Insert Template's palette entry is workbench-scoped: the editor host sets
  `lumiere.markdown.plugin.<id>` only for editor features, so it never
  appeared. Real VS Code: `test/vscode/daily-notes-templates.spec.ts` reloads
  the window with no editor open, runs Open Today's Daily Note, then runs
  Insert Template over a selection.
- Removed (2026-11-16): the `dailyNotes` plugin, its commands and settings,
  and `obsidianCompat`'s `daily-notes.json` mapping, as not useful enough to
  keep. Templates and `src/markdown/templates.ts` stay. The real-VS Code
  spec is now `test/vscode/templates.spec.ts`: it reloads the window with no
  editor open, opens a note, and runs Insert Template, which starts with the
  deferred window features on the first panel.

## Opening: the first view's chunks in the page, one editor.js (2026-11-05)

Measured in VS Code (production build, isolated profile, instrumented webview;
medians of 9 warm and 7 cold opens of a small note, a 5,000-line note and a
note with 100 properties). After the entry ran (`mw:main`), the features loaded
in three rounds, each a dynamic `import()` followed by an editor reconfigure:

| Round                              |    Files |  Bytes | Fetch to loaded                                         | Reconfigure                    |
| ---------------------------------- | -------: | -----: | ------------------------------------------------------- | ------------------------------ |
| entry (static graph)               | 55 + css | 875 KB | 47 ms after the document starts, then 12 ms to evaluate |                                |
| chrome (Properties, line numbers)  |        4 | 193 KB | 14 ms after first paint                                 | 3 ms                           |
| paint (tables, callouts, links, …) |       22 | 258 KB | 25 ms after first paint                                 | 8 ms (24 ms on the large note) |
| the rest                           |       20 | 203 KB | 18 ms                                                   | 6 ms                           |

The time was fetching, not reconfiguring. Two things made it slow. Every
round was a waterfall: a feature's chunk was fetched, parsed, and only then
were its shared chunks (the 120 KB YAML chunk in the chrome round) requested.
And the responses to those requests waited behind the main thread, busy with
the editor's own startup, so they were handled after first paint. A request
through the webview resource loader costs about 0.5 ms and the 55 entry files
queue behind each other. The entry graph is that fragmented because esbuild
puts every set of modules that a different group of lazy features shares in a
chunk of its own (median 1.1 KB). Nothing in the entry's graph is large and
unneeded (CodeMirror 174 KB, markdown-it and its parts 105 KB, DOMPurify 30
KB): the only big thing the first view does not need on most notes is YAML,
whose loader is synchronous, so it stays.

Kept:

- **Modulepreload hints.** The build writes `webview/feature-chunks.json`
  (each feature's chunks beyond the entry's graph); the VS Code host reads it
  once and `webviewHTML` lists the entry and the chunks of the first-view
  features that are on by default as `<link rel="modulepreload">`. They are
  fetched and compiled while the entry loads, and evaluated only when
  imported. Other hosts pass no list and get the page as before.
- **One `editor.js`.** The build's editor entry is a build of its own and
  `scripts/merge-entry-graph.mjs` folds the entry's static graph into
  `editor.js` (the lazy chunks import it under per-chunk names). 55 requests
  become 1; evaluating one big module costs ~13 ms more on a cold open, which
  the fetch saves (cold first paint is unchanged, warm is 20–30 ms sooner).
- **Feature phases after a task, one configure when preloaded.** With the
  chunks already fetched, the phases would run inside the first-paint frame
  (the sheet of 100 properties takes ~70 ms), so they start a task after it.
  When the page has preload hints, chrome and paint are configured together
  (`webview/feature-phases.ts`): one reconfigure fewer; a note with 100
  properties has its features ~40 ms sooner, a small note 4 ms.

Tried and dropped: preloading the entry's own chunks as well (its 55
requests then compete with the first view's: first paint 4–12 ms later, no
earlier features); `fetchpriority="low"` on the first view's hints (5–45 ms
slower to features on all three notes); folding the entry's graph without the
hints (first paint 0–12 ms sooner, features no earlier: the fetch saving is
partly lost to evaluating one big module).

Results (webview-relative, ms from the document start; medians before →
after; 9 warm and 7 cold opens each, build alternated between rounds):

|                                       | small note | 5,000 lines | 100 properties |
| ------------------------------------- | ---------- | ----------- | -------------- |
| first paint, warm                     | 116 → 92   | 140 → 120   | 120 → 88       |
| first paint, cold                     | 132 → 132  | 156 → 156   | 124 → 120      |
| features loaded (`mw:features`), warm | 131 → 81   | 185 → 116   | 299 → 129      |
| features loaded, cold                 | 150 → 125  | 194 → 171   | 384 → 190      |
| every plugin applied, warm            | 149 → 99   | 223 → 183   | 346 → 305      |
| every plugin applied, cold            | 175 → 161  | 310 → 294   | 440 → 414      |
| requests                              | 105 → 49   | 111 → 55    | 102 → 46       |

Bytes fetched are unchanged (1,568 → 1,566 KB on the small note); the VSIX is
61 KB larger (diff.js grew from 8 to 230 KB: the diff and graph pages now
carry their own copies of the code they shared with the editor's chunks). Quality checks (`pnpm test:quality`)
pass; their harness loads Lumia as one bundle, so it neither fetches chunks
nor sees the hints, and its first-paint and features-after-paint figures are
unchanged (38 and 37 ms, small note). Risks: a host that does not list the
first view's chunks (host-node: DSH, the app, the desktop app) gets the one
`editor.js` and the later phases but not the hints; a stale
`feature-chunks.json` makes a hint 404, which the browser ignores; the merge
step rewrites esbuild's chunk imports with a pattern and fails the build if
any is left over.

## First-paint snapshot of the note (2026-11-05)

Opening a note in VS Code painted nothing of it until the editor's script (57
files, 878 KB) had loaded and mounted: 110 to 150 ms of the webview's own time
after VS Code's own ~200 ms to create the iframe. The host now puts the
note's first screen in the page's first HTML (`plugins/editor/snapshot.ts`),
and the editor mounts beneath it.

- **What it draws.** The first 80 lines or 8 KB of source, as Live Preview draws
  them, with Live Preview's own classes and the settled editor's three gutter
  columns (so the text starts at the same x): headings (line 1 with its `#`
  shown, where the caret starts), paragraphs with bold, italic, strike,
  highlight, code, links, wikilinks, bare URLs, tags and escapes, bullet and
  numbered lists, one-level quotes, code fences of plain languages, rules, and
  the Properties placeholder. It ends before the first block it cannot draw
  exactly (tables, callouts, images, embeds, math, footnotes, HTML, tasks,
  setext headings, indented code, a wrapped list item, diagrams, a Properties
  sheet taller than its estimate). Everything is escaped text in `div`, `span`,
  `br` and `wbr`; no script, handler, address or image.
- **Same layout.** Hidden syntax leaves a zero-width image either side in the
  editor, and a line may break at an image: the snapshot has `<wbr>` there,
  outside the styled span. `test/browser/first-paint-snapshot.spec.ts` compares
  every line's box and text width with the editor's at 18 widths and sizes
  (within 0.5 px). The one known difference is the Properties sheet, which can
  be taller than its placeholder (`frontmatterPlaceholderHeight` is a floor):
  FM100 by 90 px in VS Code. Nothing with text sits below it then.
- **Settings.** `lumiere.markdown.editor.firstPaintSnapshot` (default on). None
  for Source mode, a centred page, right-to-left text, an inline title, the
  links plugin off, or without the line-number, change-bar and fold gutters. The
  host builds the snapshot before an Obsidian vault's own settings are read, so
  it carries a layout key (`snapshot-layout.ts`) and the editor drops it at once
  when its own settings (or a search match) differ.
- **VS Code shows a webview only after its page's `load` event**
  (`webview/browser/pre/index.html`), and a module script's import graph delays
  `load`. With the snapshot in the HTML alone, a first trial barely moved the
  first paint (76 to 88 ms from the document's start, against 64 to 136
  without). A page with a snapshot loads the editor by `import()` from an inline
  script instead (which does not delay `load`); host messages that arrive before
  the editor's listener are kept and replayed (`webview/transport.ts`); the
  script also drops the snapshot for a restored view (`getState()`).
- **Swap.** After every feature has loaded and two frames have painted (at most
  2 s), `webview/snapshot.ts` removes it.

Measured in VS Code 1.144 on the study machine, production build, the same
vsix with the setting on and off, interleaved launches (3 per cell, each
followed by 3 reopens; cold is the first open of a launch): Enter to first
contentful paint, median ms (cold n=3, warm n=9):

| Note                      | cold on / off | warm on / off |
| ------------------------- | ------------- | ------------- |
| Small.md (925 B)          | 507 / 561     | 113 / 213     |
| Large.md (93 KB)          | 522 / 636     | 175 / 223     |
| FM100.md (100 properties) | 451 / 520     | 135 / 188     |

The webview's own time to first paint falls from 112 to 148 ms to 40 to 48 ms
(inner document start to FCP). Enter to every feature loaded does not change
beyond the noise. Host cost: 5 to 7 ms on a cold open (the first parse), 2.4 ms
warm, of which about 2 ms is reading the note's settings. The text of the
snapshot is 1.4 to 2.7 KB of HTML. Layout at the swap, in the editor itself:
the first 24 lines moved 0.02 px (Small), 0 px (Large).

Not done: hosts that build their own page (host-node) get the same HTML but
this was not tried there; tasks, tables and callouts end the snapshot; line
numbers and git bars appear at the swap (the gutter is drawn empty).

## Opening: associate Lumia directly again (2026-11-06)

The #458 route (`*.md` → `"default"`, then reclaim) put VS Code's text editor
in front of every note: the tab opened as text, VS Code compiled the Markdown
TextMate grammar (~110 ms of a cold open), and Lumia reclaimed the tab after
the selection wait. Measured cold, Enter to Lumia's resolve was ~150 ms with
the 40 ms settle and ~30 ms with a direct association. The owner chose speed
over the Search range: **Use Lumia for Markdown in This Workspace** now writes
`lumiere.markdown.editor` for both patterns, and activation moves a workspace
Lumia set up the old way (`workspaceEditor` set, a pattern on `"default"`).
A text association Lumia did not write is left alone.

Reclaim's workspace default (the Search selection wait, reclaiming every text
tab) now also requires the live associations to route Markdown through text
(`routesMarkdownThroughText`). With the direct association a Markdown text tab
is one someone chose (Open as Text, an agent's showTextDocument) and follows
the ordinary reclaim rules. Tests: `associations.test.ts` (direct write,
migration, a text association Lumia did not write), `handoff-host.test.ts`
(no Search wait under the direct association; the two Search-wait tests now
set the text route explicitly).

Measured in VS Code 1.144 (installed VSIX, 7 cold / 21 warm opens of Small,
Large and FM100, interleaved): Enter to resolve fell from 167–180 ms to
36–43 ms, and Enter to first contentful paint by 64–77 ms cold (Small 406 →
329, Large 395 → 331, FM100 369 → 294). Warm opens were already direct (no
text tab) and are unchanged.

A Search click still opens Lumia with the match selected (the breadcrumb shows
its section), contrary to the 2026-10-30 note. Its scroll is off: on Small the
match sits under the sticky heading bar, and on Large the scroll stops short
and the match is below the viewport. The first Lumia editor in a window also
swaps the sidebar from Search to Explorer; that happens on any first open,
including Quick Open, on the text route too (where only a Search click
avoided it). Both are follow-ups.

## Opening a note keeps the sidebar container (2026-11-06)

The first Lumia editor in a window swapped the sidebar to the Explorer within
a second, from a Search click as much as from Quick Open (the 2026-10-30 note
only avoided it for a Search click on the text route, where the panel carried
`openedFromNativeSelection`). Cause: `outline/focus.ts` ran `outline.removeView`,
then `lumiere.markdown.outline.focus`, then `focusActiveEditorGroup`. Markdown
Outline is a view of the Explorer, and VS Code's `<view>.focus` opens the
view's container. `<view>.removeView` and `<view>.toggleVisibility`, by
contrast, act only while the view's container is the one shown (the
`removeView` command's own description in VS Code 1.144: "Hides the view if it
is visible and the view container it is located in is visible").

Findings in VS Code 1.144 (installed VSIX, fresh profile): a tree view of the
Explorer that is collapsed reports `visible: false` and fires no visibility
event, and an extension's Explorer view starts collapsed whatever its
`visibility` (Markdown Outline appeared collapsed at 300 ms to 5 s after the
open, `visibility: "visible"` notwithstanding). Nothing the extension API
exposes says which container is shown without showing it (`TreeView.reveal`
opens the view too; no command reads a context key).

Now nothing is focused on open. `createOutlineFocus` hides the native Outline
when Markdown Outline becomes visible (`outlineShown`, from the tree's
`onDidChangeVisibility`, or at once when the editor becomes active under an
Outline already on screen), and restores it on leave or dispose only if it
hid it, so a note opened and closed under Search leaves both Search and the
Outline alone. The reader expands Markdown Outline once; VS Code remembers
it, and from then on it opens expanded with the native Outline hidden (one
run sampled every 60 ms: Markdown Outline in by 180 ms, the native Outline
gone by 450 ms, so the two show together for up to ~300 ms).

Verified in VS Code 1.144 with an installed VSIX, in a fresh profile: Search
showing, a first open from Quick Open (Search still showing at 300 ms, 1, 2.5,
5 s and after closing the note) and from a Search click, then a second click
(Search showing throughout); Explorer showing, a first open (Markdown Outline
collapsed, native Outline untouched), expanding it by hand (native Outline
hidden at once, restored with the note closed), and a second launch with the
expansion remembered (Markdown Outline expanded, native Outline hidden by
450 ms). Not done: a fresh profile gets Markdown Outline collapsed on its first
open rather than expanded, and closing a note after the reader has moved from
the Explorer to another container still focuses the native Outline (the
Explorer comes up then); Lumia PDF's `pdfOutline/focus.ts` still has the old
focus and the same swap. Tests: `outline/focus.test.ts` (nothing focused on
enter; hidden once when shown; restored only when hidden; peer and dispose
cases), `outline/host.test.ts` (Search showing, Explorer showing, switching to
the Explorer under an open note, closing under each; the tree fake now keeps
every visibility listener, as VS Code's does).

## A Search click's match stays on screen (2026-11-06)

With the direct association a Search click selected the match (breadcrumb on
its section) but the scroll was wrong: on Small the match sat under the sticky
heading bar, on Large (5,000 lines) the scroll stopped 160-360 lines short.

How the match arrives (traced with host and webview marks in a VSIX built from
a clone): `activeTextEditor` is not the note at `resolveCustomTextEditor`, and
nothing is transferred. About 100 ms later VS Code 1.144 calls
`resolveCustomTextEditorNavigation` (the proposal the 2026-10-30 note found
unusable still reaches the installed extension through
`enableCustomTextEditorProposals`), then `revealRange` with the match range
and `preserveFocus`; that goes `navigation.revealPanel` -> the links plugin's
`navigate` -> `scrollTargetToTop` (`y: "start"`, since #507 for every jump,
Search matches included). `placeOpeningSelection` has no selection to place.

Two races, both from features that load after the first paint:

- Small: the one sticky correction (two frames after the jump) measured the
  bar before the stickyScroll feature had drawn it (0 px), then the bar
  appeared 22 px tall over the match.
- Large: the jump landed (topLine = match), then a late feature configure
  pinned the top line through `keepPlace`, and the sticky correction's own
  `scrollIntoView` ended that pin (a scroll the pin did not make is the
  reader's). A ~12,000 px height change above the match (133,694 px final
  against 121,662) then arrived with CodeMirror's anchoring not undoing it in
  some runs (scrollTop unchanged, top line 4005 -> 3644, match 9,600 px below
  the viewport); other runs it did, which is why it was intermittent.

Fix: `EditorService.holdAtTop(position, yMargin)` (view-state's pin: the line is
held at its place while layout settles, until the reader scrolls or types)
pins the jump's target before it scrolls, and the sticky correction moves that
hold (`ScrollHold.move`) instead of scrolling past it. The correction keeps
looking while the hold lasts (45 looks, about 1.5 s, at most 3 corrections),
so a bar that draws late, or whose row height changes once the line height is
measured (43 -> 49 px on Large), is still cleared. The pin holds the line's text
rather than the line: a heading has 16 px of padding above its text, which put
the jumped heading 16 px lower than `outline-jump-top.spec.ts` allows. The
padding is read from the line's DOM, because CodeMirror refuses layout reads
(`coordsAtPos`) while it measures, which is when the scroll handler runs.
Hosts without `holdAtTop` keep the single look. Goes through `navigate`, so Outline clicks, Go to
Heading and in-note fragment links get the same hold.

Verified in VS Code 1.144, installed VSIX, fresh profile, Search click as the
first Markdown open, then warm clicks: Small ("quote 12", line 29) lands at
22 px under the 22 px bar; Large (4005, 1859) lands 43-49 px under the 43-49 px
bar, 3 of 3 cold runs (before, with the diagnostic build, 4 of 6 cold runs
left the match off screen), and Small -> Large 108 -> Large 50 -> Small stays
on screen on each, twice. Tests: `scroll-to-top.test.ts`
(hold made before the scroll, the late and the changing bar, the bound on
corrections, the reader taking over) and `view-state.test.ts` (a held line
stays below the margin and the embedder's inset as content above grows, moving
a hold, the reader's input and another hold end it). `scrollTargetToTop` takes
an options object instead of the bare `isCurrent`.

Not done: the first-paint snapshot (top of the note) still shows until the
features load, so a Search click paints the top of the note first and the
editor then appears at the match; the host does not know the match when it
builds the page.

## Outline: scroll follow no longer fights the caret (2026-11-05)

A review of #496/#507 found four ways the outline's scroll follow went wrong.
Obsidian's outline follows the caret in Live Preview and Source and uses the
scroll position only in Reading view; Lumia keeps following the scroll too
(#496) but never against the caret.

- A scroll the caret caused (an arrow past the bottom, Page Down, Ctrl+End,
  find next, the scroll a jump makes) was reported about 100 ms after the
  caret follow, and the section at the top of the viewport took over. The
  webview's `ReadingReporter` now tells a scroll that follows a selection
  change (within `CARET_SCROLL_MS`) from the reader's own and reports only the
  latter. The caret's scroll is remembered but not reported, so a later layout
  shift to the same top line is not news either.
- Go to Heading, `[[#Heading]]` links and sticky pins also put a heading at
  the top (`scrollTargetToTop`), but only outline clicks held back scroll
  follow. Near the end of the note the `y: "start"` scroll is clamped, so the
  top line belongs to an earlier heading and the outline selected that; and a
  nested heading placed just below the sticky pins was under them for the
  probe at the viewport's top edge, so the section before it was selected.
  `readingOffset` now probes below the sticky overlay and the
  `--lumiere-inset-top` inset (found through the DOM and the CSS variable;
  nothing of sticky scroll's is imported), and the reporter observes the
  editor's `onNavigate`, so the scroll of any deliberate jump is the jump's,
  not the reader's. No host-side hold was added for these sources: they never
  reach the host as scroll reports, and the host's hold also keeps the tree
  still under a double-click, which only an outline click needs.
- After an outline click the view dropped every scroll report for a second,
  but the webview had already recorded them as sent: click row B, scroll on
  to D within the second and stop, and the outline stayed on B until the top
  line changed again. `OutlineJumpWindow` (`jump-window.ts`, moved out of
  `view.ts`, which was four lines short of its limit) now keeps the last
  report it holds back and applies it when the window ends, unless a caret
  move, another click, a refresh or a stop came after it. The report goes
  through `followReading` again, so the panel and text-version checks apply.
- With the caret or the top line above the first heading (frontmatter,
  preamble) the follow returned early and the old row stayed highlighted;
  Obsidian clears it. `TreeHandle` gets an optional `clearSelection`;
  host-node's tree emits a `deselect` event and the app's tree panel unmarks
  the current row. VS Code's TreeView can select a row (`reveal`) but has no
  API to clear the selection (`TreeView.selection` is read-only, and the
  list's `list.clear` acts on whichever list was focused last), so its adapter
  does not implement it and the row stays highlighted there. The caret from
  before an outline click, reported above the first heading, is held like any
  other so it cannot clear the clicked row.

## PR #740 revealed-fence Vim review fixes (2026-11-12, worktree)

The production correction is unchanged: Live Preview's optional
`revealedSourceBlocks` query returns `editing: "reveal"` blocks whose source is
visible; Vim's existing arithmetic correction applies them only when the motion
head starts inside the block. No fold filter was added to the query. A folded
block whose source is visible to a selection can be returned, but a caret
outside it cannot be pulled into it; the query and pure-motion regressions now
pin that boundary. The service and motion comments state the source-visible
and fold-policy contracts. The misleading selection-only assertions were
removed from `core.test.ts`.

The self-reported R1 notes are closed with focused unit coverage: a
`Vim.handleKey` path with a mocked `revealedSourceBlocks` service, `2k`, `dk`,
`Vk`, `gk`, source-mode bypass, a long HTML source block, and a Mermaid fence
under a fold. The Edit/source/render lifecycle is covered by the PR's
`rendered-after-edit.webp` Host GUI frame; source-mode typing does not use the
patched `findPosV` hook. `CHANGELOG.md` records the user-visible fix. Four
browser cases were added to `test/browser/vim-block-motion.spec.ts`; the owner
approved them on 2026-11-13.

Review fix (2026-11-13): `motion.ts` passed rendered widgets and revealed
blocks to the correction in one list, so a caret starting on a rendered widget
(an image embed, Properties) could be pulled into hidden source below. Revealed
blocks are now tagged and only they (and tables) correct from inside; a
source-motion unit pins a start on a rendered widget. No Obsidian code, CSS or
assets were copied.

## Toggle Numbered List's literal marker (#692, #702; 2026-11-12)

A static read of Obsidian 1.15.0's `toggleNumberList()` (behaviour only,
nothing copied) shows that it writes `1. ` on every nonblank selected line and
counts a numbered task's box as part of the marker, so a selection of numbered
tasks toggles off. `lineEdit` now does both; parity units cover existing
markers, quotes, indentation, blank lines, toggle-off and numbered tasks.
`toggleNumberList()` sends only `{changes}`, so the selection comes from
CodeMirror's default mapping: a position at the start of a _replaced_ marker
stays at column 0, while an _inserted_ marker maps to the right of itself.
The regression expectations follow that difference, read from Obsidian's
command and from `@codemirror/state`'s transaction mapping.
Validation: `obsidian-commands.test.ts` passes (20 tests); full gates run
separately. Table-cell refusal is not part of this command.

## Parity docs re-baselined on Obsidian 1.15.0 (#700; 2026-11-21)

Documentation only. The installed Obsidian is 1.15.0 (its Info.plist), so
DESIGN §0 and §2, `docs/PARITY.md` and the subsidiary parity docs now name it
as the reference. Its shipped `obsidian.asar` was read statically (extracted
into a scratch directory, never committed; nothing copied); no Obsidian was
run, so no row claims a live 1.15.0 observation. `docs/PARITY.md` gained
evidence labels ("behaviour measured on 1.14.4", "code read on 1.15.0", "not
observed running"), a list of what changed from 1.13.7 (font size commands
and per-device size, Mermaid replaced by Pele, MathJax 4, highlight and other
CSS variables), and static reads for the settings, command and 1.14.4-measured
rows. DESIGN §14 records 1.15.0's default hotkeys in place of the "verify"
marks (no keys bound or unbound), §15 the inverted `useMarkdownLinks` and the
folded folder settings. CAPABILITIES, the settings, vim, diagrams and
outgoingLinks READMEs drop claims the read contradicted. The behavioural
differences the reads found are listed in the PARITY status column ("differs")
and left for separate issues; the visual rows still need the owner's
disposable-vault pass.

## Unresolved links: attachments and excluded notes stay bright (#698 item 24; 2026-11-21)

Item 24 of #698 asked for unresolved Markdown links in Live Preview and links
inside embeds to be dimmed. Both have been dimmed since #146 and #152
(October); the backlog row was written against an older tree. Verifying it
found a bug in the optimistic dimming #159 added: the webview dims a link
whose target is not among the host's "known note keys", and those keys left
out every file that is not a note and every excluded note, so once the keys
had loaded (always, shortly after a note opens), `[[paper.pdf]]`,
`[report](report.pdf)` and links to excluded notes were dimmed for good: the
vault's own unresolved set never lists them, but `isUnresolved` falls back to
the known keys for any link the set does not name. `knownNoteKeys` now lists a note's basename and aliases
and any other file's name with its extension, excluded files included; path
keys were dropped, since `isUnresolved` already matches a link's last
segment. Past the 150,000-key cap it sends none (optimistic dimming off)
instead of a sorted prefix that dimmed every file after the cut.

A static read of Obsidian 1.15.0 (nothing copied) shows that its Live
Preview dims only wikilinks; Markdown links get no `is-unresolved` there,
while embeds and Reading view dim both. Lumiere keeps dimming Markdown links
in Live Preview (#146); `docs/PARITY.md` and CAPABILITIES now say it
differs, for the owner to keep or drop.

Tests: `test/unit/links/unresolved.test.ts` (known keys for attachments,
`.markdown` notes and excluded notes, those links staying bright, the cap).
Checks: the links unit tests, typecheck, eslint and Prettier on the changed
files; browser and VS Code suites not run (unit-only change).

## The link-target flash has a colour (2026-11-21)

Found in a parity read: `links.css` painted the `.is-flashing` target of a
jump with `var(--text-highlight-bg)`, `var(--text-normal)` and
`var(--highlight-mix-blend-mode)`, Obsidian's variables, which no Lumiere
stylesheet defines (and Obsidian 1.15.0 itself dropped the first). A `var()`
without a fallback that nothing defines leaves the declaration invalid, so
the flash had no background and only its 2-second rounding showed. It now
uses Lumiere's own highlight colour (`--highlight`, the colour of
`==text==`); the colour and blend-mode lines went, since they did nothing.
`test/unit/links/flash-css.test.ts` pins the colour and that every `var()`
without a fallback in `links.css` names a property a Lumiere stylesheet
declares; it fails on the old rule. Not checked by eye in a running editor.
Another undefined variable without a fallback outside this plugin
(`--editor-font` in `gitGutter.css`) is left for its own change.

## Display math while editing: what Obsidian shows (#698 item 23; 2026-11-21)

Documentation only; no behaviour changed. Item 23 asks for the typeset
formula to stay under a revealed `$$` block, as in Obsidian. A static read of
Obsidian 1.15.0's Live Preview decorations (lines 142550–142592 of the
formatted `app.js`; nothing copied) gives the exact rule: while the editor
has focus and a selection touches the span from the opening `$$` to the
closing one, the whole source shows and the formula widget is added just
after the closing `$$` (`side: 1`). It is a block under the closing line
when the opening `$$` starts its line and the closing one ends its line, and
inline after the closing `$$` when text shares either line. The widget is
kept only while the TeX is unchanged, so the preview is typeset again as the
formula is edited. Without focus the block stays rendered; an unclosed `$$`
and inline `$…$` get no preview. This matches the 2026-10-17 measurement
on 1.14.4 (docs/OBSIDIAN_REVEAL_RULES.md rule 6).

Lumiere shipped that preview (math's `editingPreview`) until #269 removed it
on 2026-10-22, after Host GUI findings BH-009 and BH-004 reported the stacked
formula as a duplicate; it has been source only since, on purpose, and the
backlog's own plan says to ship item 23 only if Obsidian's behaviour is
wanted over that choice. It is not reversed here: that is the owner's call.
Reversing it would mean restoring `editingPreview` on the math block
renderer (the livePreview hook is still there and unit-tested), adding the
focus condition and the inline placement Obsidian uses for `$$` that share a
line with text, and turning around the BH-009 unit test in
`test/unit/livePreview/reveal-plugins.test.ts` and the four browser
regressions that pin source-only (editing, keyboard-widget-input,
math-vim-click, stable-blocks), which need the browser suite to rerun.
`docs/PARITY.md` (math) and rule 6 record the read.

## Selection past the webview: what is left is the platform's (#698 item 13; 2026-11-21)

Documentation only. The backlog's item 13 says that once the pointer leaves
the webview the selection stops (citing `editor/README.md`), and plans for
the host to listen to the window's mouseup and scroll while the pointer is
outside. The premise predates the 2026-11-01 work ("Selection drags past the
note's edge in VS Code" above): a drag that leaves through the top or bottom
edge keeps extending the selection and scrolling until the pointer returns.

The plan's first two steps cannot be built. The extension host is a separate
process with no API for the workbench's pointer events, and the webview,
measured in a real VS Code window on 2026-11-01, receives nothing once a
drag leaves it: no moves, no mouseup, with or without `setPointerCapture`.
So nothing can see the pointer's position outside, or the button released
there. The third step (do not start a VS Code text selection) already holds.
What Obsidian's window still does and Lumiere cannot: scroll faster the
further out the pointer is, follow its column outside, continue through the
left and right edges, and stop at a release outside rather than when the
pointer returns. The editor README's limits and a new `docs/PARITY.md` row
say so. Pointer Lock, the one way a page keeps receiving moves, hides the
pointer while it holds, so it is not a fit.

## Obsidian 1.15.0's default editor hotkeys (#699; 2026-11-21)

Owner decision (2026-11-21): bind Obsidian 1.15.0's default editor hotkeys
wherever VS Code and Cursor have no default on the key while a note has focus,
and list the clashes in CAPABILITIES.md ("Hotkeys"). The defaults come from a
static read of the shipped `app.js` (each `addCommand`'s `hotkeys`; nothing
copied). Newly contributed, scoped like every note key to the focused Lumiere
editor: Toggle Comment (Mod+/), Toggle Checklist Status (Mod+L, not in Cursor,
where the Cursor bridge has the key for the chat) and Open Link to Side
(Mod+Alt+Enter). The editor already handled Mod+/ and Mod+L in its own
keymap; Mod+Alt+Enter is added there too, stopping the event so VS Code does
not run the command a second time. On macOS Cmd+Option+F now opens Replace
(Obsidian's and VS Code's key there; Cmd+H hides the application), in the
capture-phase find keys, the find keymap and the find bar.

Left unbound: Mod+D (VS Code's Add Selection to Next Find Match, which the
note does too), Mod+E (Toggle Text Editor, owner decision; no Reading view),
Mod+O (Open File), Alt+Enter (Page Preview of the caret's link, Lumiere's own
key) and Mod+Enter (the editor's follow-in-place). The last two clash with
Lumiere's own keys, not VS Code's, so they are kept and flagged for the owner.
Mod+Alt+Shift+Enter has no command. Set Heading's Mod+Alt+0…6 stays (#310);
the docs already said 1.15.0 binds no key to it.

Tests: `test/unit/settings/editor.test.ts` pins the new bindings and the
unbound clashes (it previously pinned Toggle Comment and Toggle Checklist as
unbound, the state before this decision); `test/unit/features/link-keys.test.ts`
the Mod+Alt+Enter keymap; `find-keys.test.ts` and `find-navigation.test.ts`
the macOS Replace key. `pnpm test:vscode` is required for the contribution
change and is left to the owner.

## Search matches reveal source (#699; 2026-11-21)

DESIGN §11.3's "Later: search matches reveal source". Obsidian 1.15.0's Live
Preview builders reveal a range when the selection touches it (while the
editor has focus) or when its search highlight lies in it (static read of the
shipped `app.js`; nothing copied). Lumiere's find bar selects each match it
moves to, and its reveal rule follows the selection, so most syntax was
already revealed; `reveal-rules.test.ts` now pins that for a link's
destination and label, emphasis markers, a highlight, an escape and a heading
marker. The gap was the renderers that keep rendering under a selection:
footnote references (only a caret reveals them) and images (they stay
rendered whatever the caret does). `livePreview/find-match.ts` names the find
bar's current match (while the bar is open, the main selection when it is
exactly a match of its query), exported as `findMatchTouches` through the
plugin's `api.ts`; footnotes and embeds reveal the source for it. It needs
the bar open because CodeMirror keeps the query after the bar closes and
seeds it with whatever text was selected when its state was made. Tables and
Properties keep their widgets for a match.

Tests: `find-match.test.ts`, the new `reveal-rules.test.ts` cases,
`test/unit/footnotes/inline.test.ts` and
`test/unit/livePreview/reveal-plugins.test.ts` (images), with a find-bar
helper in `test/unit/support/find-bar.ts`. No browser test was added.

## Typography: the note's line height is already Obsidian's 1.5 (#699; 2026-11-21)

Documentation only. #699 took its typography item from CAPABILITIES.md's
editor row, which still described the behaviour the owner replaced on
2026-10-10: at VS Code's default `editor.lineHeight` (0) a note's lines were
as tall as the built-in editor's (19px at 14px). Since then the note has its
own `lumiere.markdown.editor.lineHeight` (default 1.5, a multiple of the
note's own `lumiere.markdown.editor.fontSize`, default 16) and VS Code's
`editor.fontSize` and `editor.lineHeight` do not apply to notes
(`src/plugins/editor/font.ts`, pinned in `test/unit/settings/editor.test.ts`;
docs/HANDOVER.md "Line height", PARITY's line-height rows). So Lumiere already
follows Obsidian whether or not the user set `editor.lineHeight`; the row is
corrected and no layout, budget or browser expectation changes.

## Folds kept per note (#698 item 14; 2026-11-21)

A static read of Obsidian 1.15.0's shipped `app.js` (behaviour only, nothing
copied; line numbers in docs/PARITY.md) shows its fold store: one record per
file path in local storage, saved half a second after a fold, an unfold or an
edit in any leaf of the file and when a leaf closes, and applied whenever a
leaf loads the file. Other leaves of the file are not refolded live.

Lumiere now keeps a note's folds for the note. The folding plugin gained a
host half (`folding/host.ts`, a critical panel host) over the host service
`storage`: `load` gives a panel the note's saved folds when it opens (a
reopen, a second panel, a window reload), and `save` records them. Per
AGENTS.md editors stay tracked per panel; only the saved record is per note
(keyed by the note's URI), and the store remembers which open panel holds
it. The choice for two panels of one note: each keeps its own folds while
open, and the note keeps those of the panel where the reader last folded or
unfolded (a claim), brought up to date 500 ms after each text change while
that panel holds the record. An edit or the close of the other panel never
overwrites it, so the panels do not undo each other's folds; Obsidian, which
saves from every leaf, lets the last leaf changed or closed win. A note
opened when no open panel holds its record makes that panel the holder.
Saved folds keep their line-text check, so a note changed while no panel
showed it does not fold other lines. At most 500 notes and 1000 folds a
note are kept. The panel's own `folded` view state still carries folds
across a rename and Back/Forward.
Validation: `note-store.test.ts` (last fold wins; another panel's edit and
close do not; panel B opens with panel A's folds through the RPC),
`note-folds.test.ts` (when a panel sends, the restore is not a fold),
`view-state.test.ts`, `test/unit/features/*.test.ts`, the markdown package
typecheck, eslint and `pnpm contributions --check`. Browser, quality and
real-VS Code suites not run here (CI and the owner run them).

## Callout disclosure follows the note (#698 item 15; 2026-11-21)

The backlog asked to store a callout's disclosure with the note, next to its
folds. A static read of Obsidian 1.15.0's shipped `app.js` (behaviour only,
nothing copied; lines in docs/PARITY.md) shows it keeps none: a foldable
callout's state lives only in its rendered element, set from the note's `-`
when rendered, and is in neither the per-file fold record nor a leaf's
state. So "follows the note" means the note's sign decides on every load,
not a stored toggle; storing it per note would not be Obsidian's behaviour.
Lumiere already started a second panel and a reopen from the sign; a window
reload restored the panel's toggles from its saved view state. View-state
contributions can now be `transient`: carried when the panel's view moves (a
rename, Back and Forward) and through a disable and enable in the same view,
but left out of the state saved for a reload and not restored from one
(including states saved before this change). Callout disclosure is one, so a
reload starts every callout from its sign. Kept on purpose: a toggle
survives re-renders within the panel (Obsidian's resets when the callout is
drawn again). If the owner wants the backlog's per-note sharing instead,
that is a decision against Obsidian's behaviour.
Validation: `contributions.test.ts` (transient keys move with the view, come
back after a disable in the same view, are not saved for or restored after a
reload), `callouts/view-state.test.ts` (a second panel starts from the
sign), `src/plugins/editor/*.test.ts`, `test/unit/editor`,
`test/unit/callouts`, the markdown typecheck and eslint. Browser, quality and
real-VS Code suites not run here.

## Block ids on demand across the vault (#698 item 25; 2026-11-21)

`[[Note#^` and `[[Note^` already offered every block of a note and gave a
picked block without an id one; `[[^^` offered only blocks with an id. A
static read of Obsidian 1.15.0's shipped `app.js` (behaviour only, nothing
copied; lines in docs/PARITY.md) shows `[[^^` reading every Markdown note's
blocks, leaving out the block holding the caret, and the same id allocation
on pick (six random hex digits, not letters from the block text as the
backlog guessed). It has no Copy link to block command: ids are otherwise
made only by Bookmark block and a canvas card's Narrow to block, so no
command was added. `SuggestionIndex.prepare` now reads every non-excluded
note for `[[^^` (16 at a time, each kept until it changes, stopping when the
query is cancelled so the next keystroke continues), and the query carries
the caret so the block being typed in is not offered. Picking a block
reuses the existing id insertion: in the note being edited within the same
edit, in another note through `addBlockId`. VS Code's text editor still
offers only blocks with an id.
Validation: `test/unit/suggest/note-blocks.test.ts` (every note's blocks
offered, the caret's block left out, ids for this note and another, a
cancelled query reads nothing, a note is read again only after it changes),
`test/unit/suggest/*.test.ts`, the markdown typecheck and eslint. Browser,
quality and real-VS Code suites not run here.

## Outline: drag a heading to move its section (#699; 2026-11-21)

Obsidian 1.15.0's Outline, read in its shipped code (behaviour only, nothing
copied): a heading row dropped before or after another moves the heading's
section, up to the next heading of the same or a higher level, to that
place in the note; levels are kept, the text before the insertion point and
the section are padded to end in a blank line, and a drop inside the section
or right after it does nothing. Markdown Outline does the same. `TreeSource`
gains an optional `drop`; VS Code's adapter gives such a tree a
drag-and-drop controller that carries rows only within the tree. VS Code
reports the row dropped on, not its half, so a drop goes before that
heading, and below the last row to the end of the note. The move is one
edit to the note's `TextDocument` (one Undo), refused if the note changed
since the rows were built. host-node's trees never call `drop`, so outside
VS Code rows are not draggable yet (its README says so).

Validation: unit tests for the section move (`move-section.test.ts`), the
drop's document edit with CRLF and stale-text guards (`section-drag.test.ts`)
and the VS Code controller (`test/unit/host/tree-drag.test.ts`); outline
tests, typecheck, ESLint and Prettier pass. Not run here (another agent's
real VS Code suite was running): `pnpm test:browser`, `test:quality`,
`test:vscode`.

## Rename Heading in the note's menu (#699; 2026-11-21)

Obsidian 1.15.0, read in its shipped code (behaviour only, nothing copied),
offers **Rename heading** in the editor's right-click menu whenever the
caret's line is a heading, besides the `editor:rename-heading` command; its
links are renamed only through that modal, never when a heading's text is
typed over. Lumiere had the command (2026-10-17) but not the menu item, and
DESIGN §13 still called heading renames a later enhancement.

The editor's menu context now also carries
`lumiere.markdown.selectionOnHeading`: whether the selection, as the browser
has it when the menu opens, starts on an ATX heading line (a `#` line in code
is not one). Link updates contributes Rename Heading… to `webview/context`
under it. Link updates is a window plugin, which has no per-note
`plugin.<id>` key, so the contributions script gates a workbench-scoped
command's note-menu item by its plugin switch (`config.…enabled`), as the
palette does; host-node's menu now reads `config.lumiere.markdown.*` keys
from the settings, as its palette did, so the item shows there too.

Validation: unit tests for the heading-line rule, the menu context, the
generated menu entry and host-node's config-gated item; linkUpdates, plugin
and contributions tests, typecheck (markdown, host-node), ESLint, Prettier
and `pnpm contributions --check` pass. Not run here: `pnpm test:browser`,
`test:quality`, `test:vscode`.

## Vault Search: Obsidian's search pane as a native view (#699; 2026-11-21)

Obsidian 1.15.0's global search (read in its shipped code; behaviour only,
nothing copied) opens a pane that lists each matching file with its match
lines; Lumiere had the same query syntax only in `query` blocks, and a tag
click's quick pick. The search plugin gains a window half (`view.ts`, the
pattern of the Tags view): **Search Vault…** asks for a query (the last one
filled in) and runs it with the blocks' worker and `searchVault`, now
callable without a source note (links relative to the vault's root), over
the active note's vault. The Explorer's **Vault Search** view shows a row
per file (folder, match count), open on its match lines; clicks open the
note at the match. The query reruns a second after the index settles while
the view is visible. The view shows beside a Lumiere editor, and anywhere
while it holds results (`lumiere.markdown.search.hasResults`).

Left as documented differences: a native tree has no match highlight and
no search-as-you-type input; no match-case, explain, sort, extra-context or
copy controls; no key (Mod+Shift+F is VS Code's Find in Files); the Tags
view's click still opens a quick pick.

Validation: unit tests for the view's rows, queries, refresh, clearing,
cancellation and the vault-less message (`vault-search.test.ts`) and for a
search with no source (`query.test.ts`); search, identity, plugin and
contributions tests, typecheck, ESLint, Prettier and `pnpm contributions
--check` pass. Not run here: `pnpm test:browser`, `test:quality`,
`test:vscode`.

## The rest of #699's documented limits: decisions (2026-11-21)

Each limit was read against Obsidian 1.15.0's shipped code (behaviour only,
nothing copied). Three are implemented in their own pull requests: dragging
a heading in Markdown Outline moves its section (#788); Rename Heading… is in
the note's menu on a heading line, the part of Obsidian's heading rename
that was missing, and typing over a heading does not update links in
Obsidian either (#790); Search Vault… and the Vault Search view stand in for
the search pane (#792). The others are decided here:

- **Quick switcher key.** Obsidian's Mod+O is VS Code's Open File, bound
  for the whole window; bound inside notes it would take Open File away
  there, and no other key is Obsidian's. Left unbound; the quickSwitcher
  README gives the `keybindings.json` entry that binds Mod+O in notes.
  Choosing a key of Lumiere's own is the owner's call.
- **PDF embeds.** Obsidian embeds its whole PDF viewer. Lumiere's embed
  draws one page with page buttons and opens Lumiere PDF, the full viewer,
  in its own editor (DESIGN §1): that viewer is a React interface over
  PDFium in a worker, a note's page allows no worker, and loading it into
  every note embedding a PDF would weigh on opening notes. DESIGN §1's
  stale "card that opens the PDF" text now says this.
- **Community plugins, themes, CSS snippets.** Plugins for Lumiere are VS
  Code extensions on its API (AGENT.md); the in-note Obsidian plugin runtime
  was removed for its cost (2026-10-27). Colours follow the VS Code theme.
  CSS snippets already load from the vault's config folder as
  `appearance.json` enables them, so nothing was missing there.
- **External link page preview.** Obsidian 1.15.0 does not preview external
  links either: its editor and Reading view send `hover-link` only for
  internal links (and footnotes in the editor). Lumiere matches; the
  CAPABILITIES row and the pagePreview README say so.
- **Reading-view footnotes section.** Declined with Reading view (owner
  decision); the footnotes README and CAPABILITIES say so.

Documentation only: CAPABILITIES, DESIGN §1, the embeds, footnotes,
pagePreview and quickSwitcher READMEs, and two PARITY rows ("not observed
running").

## Display math keeps its formula typeset while edited (#698 item 23; 2026-11-21)

Owner decision (2026-11-21): display math follows Obsidian 1.15.0, reversing
#269 (2026-10-22), whose source-only reveal answered Host GUI findings
BH-009 and BH-004 (the stacked formula read as a duplicate). The rule is the
one the static read above records: while the editor has focus and a
selection touches a `$$…$$` span, the whole source shows and the formula is
typeset again just after the closing `$$`, as a block below it when the
opening `$$` starts its line and the closing one ends its line, inline after
the `$$` otherwise; without focus it stays rendered; an unclosed `$$` and
inline `$…$` get no preview.

- Focus: Live Preview keeps the editor's focus in a state field
  (`livePreview/editor-focus.ts`), set by CodeMirror's focus-change
  transactions and once when installed into a focused editor
  (`editor-focus-tracking.ts`), since block decorations are a state field.
  A block renderer asks for `revealsOnlyWhileFocused`; `isSourceRevealed`
  (`revealed-block.ts`) applies it to the block decorations and to every
  query that asks whether a block shows its source (visible position,
  source visibility, revealed blocks for motion). The find bar's match
  reveals a formula while the find field has the focus, as Obsidian's
  search highlight does. A focus change is not "metadata": it redraws only
  the blocks the selection touches (`invalidation.ts`). A state with no
  focus field (unit tests) counts as focused, so other reveal tests are
  unchanged.
- Preview: math sets `editingPreview` again (the hook #269 left in place),
  with `isBlock` naming the placement (`math/editing-preview.ts`). The
  inline placement (a `$$` formula in a paragraph, or one whose closing line
  carries text) is drawn by math's inline renderer through a new
  `InlineContext.widgetAfter`; a click on it selects the formula before it,
  without its `$$`. The preview is a new widget whenever the TeX changes, so
  it is typeset again as the formula is edited.
- Differences, documented in the math README, rule 6 and `docs/PARITY.md`:
  `$$` after quote markers count as starting their line (Lumiere renders
  quoted display math as a block, so its preview is a block too; Obsidian
  renders both inline in the quote); a quoted multi-line formula whose
  closing line carries text gets no inline preview (its click could not map
  back); `$…$` keeps revealing without focus.

Tests: the BH-009 unit test in `test/unit/livePreview/reveal-plugins.test.ts`
now pins the preview after the closing `$$` at every caret position while
focused, the rendered block without focus and the find-bar reveal; a second
test pins no block preview for text after the closing `$$` or an unclosed
`$$`. New: `test/unit/math/editing-preview.test.ts` (placement, focus,
inline preview and its click), a focus case in
`src/plugins/livePreview/invalidation.test.ts` (selection-only invalidation;
incremental decorations equal a full rebuild over random caret moves and
focus changes; it fails without the focus check in `blockDecorations`), and
an inline-placement case in `core.test.ts`. Browser specs that pinned
source-only, changed with the owner's approval to the pre-#269 assertions:
`editing.spec.ts` (preview below the source, now also typeset again after
typing), `keyboard-widget-input.spec.ts` (one and two clicks, the second on
the preview), `math-vim-click.spec.ts` and `stable-blocks.spec.ts` (the
preview keeps its height with the source above it).

Checks: markdown unit tests, typecheck (repository), eslint and Prettier on
the changed files; the browser specs editing, keyboard-widget-input,
math-vim-click, stable-blocks, selection-inline and math-remount-height
(64 passed). The full browser and quality suites and `pnpm test:vscode` were
not run here (CI runs the first two; the change touches no editor
integration).

## Fold All, Unfold All and Toggle Fold Properties fold Properties (#787; 2026-11-21)

Obsidian 1.15.0, read in its shipped code (behaviour only, nothing copied):
`editor:fold-all` and `editor:unfold-all` each call
`metadataEditor.setCollapse(true, false)` before folding the text, so both
collapse the note's Properties and neither expands them (1.13.7 does the
same). `editor:toggle-fold-properties` collapses the Properties view when it
can show, and otherwise, in an editing view, folds the front matter: a fold
service (present while Fold heading or Fold indent is on) folds a first
`---` line through the next `---` line from the note's start, and the
command unfolds a fold at the note's start instead when there is one.
Lumiere did neither.

The Folding plugin's Fold All and Unfold All commands now emit
`folding/allCommand` before folding; Properties collapses the sheet of a
note with front matter on it, through the same path as its heading (so the
note remembers it). Toggle Fold Properties folds or unfolds the front matter
where the YAML shows as text (Source mode, or `properties.display`
`source`), with CodeMirror's fold state, as other plugins already use it;
elsewhere it still clicks the sheet's heading. Lumiere's gutter and Fold
All do not fold the front matter in Source mode, as Obsidian's fold service
does; Vim's zM and zR run the same commands, so they collapse Properties
too. Both are documented.

Validation: unit tests src/plugins/properties/folding.test.ts and
src/plugins/folding/fold-all.test.ts; folding and properties tests,
typecheck, ESLint and Prettier pass. Not run here (other agents' suites):
`pnpm test:browser`, `test:quality`, `test:vscode`.

## Follow Link follows reference links and tags (#787; 2026-11-21)

Obsidian 1.15.0, read in its shipped code (behaviour only, nothing copied):
Follow link, Open link in new tab, to the right and in a new window all take
the clickable token at the caret (`getClickableTokenAt`) and follow it
(`triggerClickableToken`): internal and external links; full and collapsed
reference links, through the note's definition, opened only when the
destination has a scheme; a tag opens search for `tag:#…`; block IDs and
footnote references are found but not followed. Lumiere's commands followed
wikilinks, inline Markdown links and bare URLs only.

The links plugin's three commands now also take a full or collapsed
reference link (`referenceLinkAt`, src/plugins/links/caret-link.ts): the
first definition of the label in the note, matched as CommonMark matches
labels; a destination naming a note opens it, as `[text](note)` does, where
Obsidian shows a notice. With no link at the caret they ask
`links/followToken` (bail); the Tags plugin answers for a tag at the caret
(`tagAt`) with the same search a click on the tag runs. Links knows nothing
of tags. Key bindings are unchanged (#699's owner decision is pending): the
editor's own Mod+Enter and Mod+Alt+Enter still follow links only.

Validation: unit tests for reference links (src/plugins/links/links.test.ts)
and the tag at the caret (test/unit/tags/clicks.test.ts); links and tags
tests, typecheck, ESLint and Prettier pass. Not run here (other agents'
suites): `pnpm test:browser`, `test:quality`, `test:vscode`.

## Image shrink stops at 20 px (#787; 2026-11-21)

Obsidian 1.15.0's `resizeSelectedImage` (read in its shipped code;
behaviour only, nothing copied) steps to the next or previous multiple of
25 and clamps the result between 20 px and the text's width, so `-` takes
a 25 px image to 20 px. Lumiere's `steppedWidth` stopped at 25 px; its
floor is now 20 px. Another difference seen in the same code, not changed
here: Obsidian shrinks a written width wider than the text from that width
(a `|400` image in 316 px of text steps to 375, clamped to 316), where
Lumiere steps from the text's width (to 300).

Validation: test/unit/embeds/image-size.test.ts; embeds tests, ESLint and
Prettier pass. Not run here: `pnpm test:browser`, `test:quality`,
`test:vscode`.

## Table sort compares the shown text (#787; 2026-11-21)

Obsidian 1.15.0 (read in its shipped code; behaviour only, nothing copied)
sorts a table's body rows by each cell's rendered text (`innerText`) with a
numeric, case-insensitive collator, ties in their order; the items are in
the cell menu and in the column grip's menu, and there is no sort command.
Lumiere compared the cells' Markdown with the same collator. The sort
operation now takes the text each row's cell shows (`shown`, from the
grid's rendered cells; a cell without a rendering gives its Markdown), and
the table controller passes it for every sort, from either menu or the
palette.

Entry points, reported rather than removed (removing UI is the owner's
call): Lumiere has Sort by column in the cell menu and the column grip's
menu, as Obsidian does, and also the palette commands **Table: Sort
Ascending** and **Table: Sort Descending**, which Obsidian lacks. The
issue's "only in the cell's context menu" leaves out Obsidian's column grip
menu.

Validation: src/plugins/tables/operations.test.ts; tables tests, typecheck,
ESLint and Prettier pass. Not run here: `pnpm test:browser`,
`test:quality`, `test:vscode`.

## Fuzzy search ignores accents (#787; 2026-11-21)

Obsidian 1.15.0's fuzzy search (read in its shipped code, behaviour only,
nothing copied) matches without accents: a Latin or Greek letter, or
Cyrillic `ё`, folds to its canonical decomposition without the combining
marks U+0300–U+036F, the marks fold to nothing, and a query typed with an
accent loses 0.05 on a match whose text does not keep it. Lumiere's
`src/shared/fuzzy.ts` compared the text as written, so `cafe` missed
`café` in link suggestions, the quick switcher, the tag and symbol pickers
and the settings search. `src/shared/fuzzy-fold.ts` now folds the query and
the text, keeps where each folded character came from, and gives the
matched ranges back in the text as written (a decomposed letter's marks
join its range). Scores are computed on the folded text, as Obsidian's are,
so the 1.14.4 score table still holds for unaccented text. A ligature
(`ﬃ`) is still its own text: neither app folds compatibility forms.

Validation: `test/unit/ported/match.test.ts` (the old "text is not
normalized" test now expects a decomposed `Å` to match `å`, as 1.15.0
does; new tests for folding and the 0.05); unit tests, typecheck, ESLint
and Prettier pass. Not run: `test:browser`, `test:quality`, `test:vscode`
(no editor-integration change).

## Backlinks sort names numerically (#787; 2026-11-21)

Obsidian 1.15.0's backlinks view sorts files by name with its numeric
collator (base sensitivity), so "Note 2" comes before "Note 10" (read in its
shipped code, the sort table its search results share; behaviour only).
`sortBacklinkPaths` compared names with `localeCompare` without numeric
order. It now uses a numeric, base-sensitivity `Intl.Collator`, both ways
and as the modified-time orders' tie-break; the full path still breaks
ties between equal names.

Validation: `test/unit/backlinks/sort.test.ts` (numbers sort by value);
unit tests, typecheck, ESLint and Prettier pass. Not run: `test:browser`,
`test:quality`, `test:vscode` (no editor-integration change).

## Vim: no `gc`, as in Obsidian (#787; 2026-11-21)

Obsidian 1.15.0's `lib/codemirror/vim.js` maps no `gc` (read in its shipped
file; behaviour only). `@replit/codemirror-vim` maps `gc` to its
toggle-comment operator, and the Vim README and PARITY listed it as the one
key Lumiere's engine had beyond Obsidian's, a difference rather than a
deliberate addition (DESIGN, the plan and the docs name no reason for it).
`comment-operator.ts` unmaps it when the Vim plugin starts and maps the
library default back when it stops, as `<C-p>` and `<C-a>` are released.
Toggle Comment stays on Mod+/.

Validation: `src/plugins/vim/comment-operator.test.ts` (`gcc` runs
`toggleLineComment` before, nothing after, and again after the restore);
unit tests, typecheck, ESLint and Prettier pass. Not run: `test:browser`,
`test:quality`, `test:vscode`.

## Rename Heading accepts any name (#787; 2026-11-21)

Obsidian 1.15.0's Rename heading (read in its shipped code, the modal near
line 87580; behaviour only) refuses only an empty name. It writes the name
as typed into the heading line, and into each link to the heading with
`:`, `#`, `|`, `^`, `\`, line breaks, `%%`, `[[` and `]]` turned to spaces
(runs of spaces made one, ends trimmed); a Markdown destination gets its
spaces encoded. Links still reach the heading because headings are matched
with punctuation read as spaces. Lumiere refused `# | ^ [ ]` in the name.

`headingSubpath` (`heading-rename.ts`) now gives a link's subpath as
Obsidian writes it, and `headingNameProblem` accepts any name except one
with nothing left for a link (`#|^`), for which Obsidian would write
`[[Note#]]`, a link that no longer names the heading. Markdown destinations also get `%`,
and a space or parenthesis (bare) or `<` and `>` (angled), percent-encoded,
where Obsidian's form could break the link. Checking that every renamed
link resolves found `noteFragment` refusing a fragment with a `%` that
starts no escape (`[[Note#100% done]]`); it now reads such a `%` as text,
as `decodeLinkPath` does. A heading whose text looks like an HTML tag
(`a < b > c`) is still labelled without it by `headingLabel`, so a link
written with that text does not reach it; that is the heading index's
existing difference, not the rename's.

Validation: `test/unit/linkUpdates/heading-rename.test.ts` (any name
accepted; links renamed with `| # ^ [ ] [[ ]] : % ( >` resolve to the
heading through `metadata` and `noteFragment`; the written forms) and
`test/unit/metadata/fragments.test.ts` (a bare `%`); unit tests,
typecheck, ESLint and Prettier pass. Not run: `test:browser`,
`test:quality`, `test:vscode`.

## Templates: variables in any case, Insert Current Date and Time (#787; 2026-11-21)

Obsidian 1.15.0's Templates core plugin (read in its shipped code, lines
172445–172660 and its variable expansion near line 78394; behaviour only,
nothing copied) matches `{{title}}`, `{{date}}`, `{{time}}` and their
`:FORMAT` forms without case, and has two more commands, Insert current
date and Insert current time, with no default keys. They format the current
moment with the plugin's date format (default `YYYY-MM-DD`) or time format
(default `HH:mm`) and insert it at the selection's head without replacing
the selected text, the caret after it; they need no templates folder.
Lumiere's variables were case-sensitive and it had neither command.

- `src/markdown/templates.ts`: the variable pattern ignores case;
  `currentDateTime` formats one date or time, shared by the variables and
  the commands.
- `insert.ts`: `insertAtCaret` takes the head from `captureCursor` and
  inserts there; `insertAtSelection` and `insertTemplate` are unchanged.
- **Insert Current Date** and **Insert Current Time**
  (`lumiere.markdown.templates.insertCurrentDate`/`insertCurrentTime`), in
  the palette while a Lumiere editor is active, with no keys; a format
  token Lumiere cannot write is inserted as written and named in a message,
  as for templates.

Contributions changed (two commands, two setting descriptions):
`pnpm contributions --check` passes; `pnpm test:vscode` was not run here.

Validation: `test/unit/templates/expand.test.ts` (variables in any case;
the two formats and their defaults), `test/unit/templates/insert.test.ts`
(the head insert keeps the selection's text); the inventory test lists the
commands in `docs/MANUAL_TEST_PLAN.md` (a new templates step) and
`docs/PARITY.md`. Unit tests, typecheck, ESLint and Prettier pass. Not run:
`test:browser`, `test:quality`, `test:vscode`.

## Quick switcher: Obsidian's modifier keys, attachments in the empty query (#787; 2026-11-21)

Obsidian 1.15.0's switcher (read in its shipped code, `switcher:open` near
line 166846 and its file suggester near line 140805; behaviour only)
opens the chosen row in the current tab on Enter, in a new tab on
Mod+Enter, to the right on Mod+Alt+Enter and in a new window on
Mod+Alt+Shift+Enter; Shift+Enter creates the typed name and
Mod+Shift+Enter creates it in a new tab. With an empty query it lists the
recently opened files, attachments included under its default "Show
attachments". Lumiere's switcher had only Enter and left attachments out
of the empty query.

- VS Code tells a quick pick nothing about the keys that accepted it, so
  `accept.ts` contributes one hidden command per key, bound with
  `inQuickOpen && lumiere.markdown.quickSwitcherOpen`: the switcher sets
  that context while its pick is open, and each command notes how to open
  and runs `workbench.action.acceptSelectedQuickOpenItem`. The bindings
  therefore never reach the note (where Mod+Enter follows a link) or VS
  Code's other quick picks (where Mod+Enter opens to the side). New tab
  maps to `vaults.open(…, { tab: true })`, the navigation's `tab` place
  (a tab that stays open, Lumiere's Mod-click); to the right maps to
  `side`. The new window (Mod+Alt+Shift+Enter) is not bound. In host-node
  `setContext` and `workbench.*` do nothing, so only Enter applies there.
- `recent.ts` records any file; the switcher records the files it opens,
  since VS Code's image and PDF editors do not report opens to Lumiere.
  `switcherItems` lists an attachment for an empty query only when it is
  among the recent files; notes keep their mtime fallback.
- Bookmarks: Lumiere has no bookmarks feature (CAPABILITIES, "Not
  implemented"), so the switcher lists none; the README says so. Nothing
  was built.

Contributions changed (four hidden commands with keys):
`pnpm contributions --check` passes; `pnpm test:vscode` was not run here
and is needed before merging (new keybindings and a context key in the
extension host).

Validation: `test/unit/quickSwitcher/host.test.ts` (each key's place,
creation from the typed name, the context set and cleared, the accept
command run), `ranking.test.ts` (recent attachments listed, others not),
`recent.test.ts` (attachments recorded), `test/unit/settings/editor.test.ts`
(the keys are bound only in the open switcher; no note key on Mod+Enter);
unit tests, typecheck, ESLint and Prettier pass. Not run: `test:browser`,
`test:quality`, `test:vscode`.

## Editing commands follow Obsidian 1.15.0 (#787), 2026-11-21

Items of #787 the owner approved fixing (2026-11-21), each read in Obsidian
1.15.0's shipped code (behaviour only, nothing copied) and not observed
running. One commit per item.

- **Inline formats skip line markers and edge spaces.** Obsidian's
  `toggleMarkdownFormatting` and `toggleHighlight` trim the selection's edge
  spaces, then wrap each line from after its list indent, quote, list, task
  or heading marker, trimmed, and skip a table, code or math line the
  selection runs past. `formattableParts` (formatting/line-parts.ts) picks
  those parts for bold, italics, strikethrough, highlight, inline code,
  inline math and the highlight colours. Toggle Comment keeps wrapping the
  selection as it is: 1.15.0's `toggleComment` neither trims nor skips
  markers, so #787's "comment" was not a difference. Left: the selection
  ends on the formatted text, where Obsidian's keeps a selected leading
  marker. Unit tests in obsidian-commands and highlight-colours.
- **A selection ending at column 0 includes that line.** Obsidian's line
  commands take the lines from the lower to the higher of each range's
  anchor and head lines (`processLines`: Set Heading, the bullet, numbered,
  quote and checklist toggles), `insertBlock` grows each range to
  `lineAt(to)` (Insert Code Block, Insert Math Block), and `insertCallout`
  quotes through the `to` cursor's line, so a forward or backward selection
  ending at the start of a line includes it. Lumiere left that line out on
  purpose; `lineEdit`, `fenceLines`, `checklistEdit`, `mathBlockEdit` and
  Insert Callout now include it. Copy Link for Agent keeps excluding it (its
  own reference format, DESIGN §17). Tests that pinned the exclusion
  (formatting, tasks, callouts) now pin the inclusion; new ones cover both
  directions.
- **Toggle Blockquote quotes blank lines.** `toggleBlockquote` calls
  `processLines` with blank-skipping off (as in 1.13.7), so a blank line in
  a selection of several gets `> `, and because it has no quote the whole
  selection counts as unquoted: quoted lines stay, the blank ones are
  quoted. `lineEdit` keeps blank lines for the quote only; the unit test
  that pinned the skip now pins this.
- **Line and insert commands act at every selection.** `processLines`
  gathers the lines of every range (one set, so blank lines are skipped
  when the set has several, and one step decides a checklist toggle for
  all); `insertBlock`, `insertMarkdownLink`, `triggerWikilink` and
  `insertHorizontalRule` edit per range. `selectedLines`
  (src/markdown/selected-lines.ts, shared by formatting and tasks) and
  `changeByRange` in `linkEdit`, `ruleEdit`, `fenceLines`, `mathBlockEdit`
  and `wikilinkEdit` do the same. Each block selection stays on its text,
  where Obsidian shifts every range by the first one's offset. Insert
  Callout, Insert Table, Insert Tag and Insert Footnote use the main
  selection in Obsidian too and are unchanged.
- **Swap Line moves list items whole.** New since 1.13.7: with
  `smartIndentList` on and one selection, `swapLineUp`/`swapLineDown` take
  the item at the selection's first line with the lines under it (grown
  over following siblings to the selection's end), then swap it with the
  sibling or the one paragraph line beyond; next to a shallower item it
  moves out before the parent (up, when the parent has a sibling above;
  the next sibling takes its number) or in as the next item's first child
  (down, numbered as that child, or `1.`). Nesting counts tabs or four
  spaces; lines in code, math and frontmatter are no items. Otherwise
  CodeMirror's line move, as before. Rewritten from the read rules in
  `list-blocks.ts` and `swap-lines.ts`; the smartLists plugin provides a
  `smartListsOn` facet (src/markdown/smart-lists.ts) for the switch, so
  formatting does not reach into it. Not done: Obsidian carries folds
  inside the moved item. Unit tests: swap-lines.test.ts.
- **Square-emoji highlight colours.** 1.15.0's colour table maps 🟥🟧🟨🟩🟦🟪
  to red, orange, yellow, green, blue and purple beside the round emoji;
  Reading view puts the colour name in `data-highlight`, Live Preview draws
  its swatch for it, and the commands treat it as that colour, writing round
  emoji except where a covered highlight of the colour already has a marker,
  which they keep. `highlightColourAt` (dialect/highlight.ts), which every
  parser, renderer and command uses, now knows both sets, so Lumiere's own
  colour styles apply; Home's opener rule (editor/line-start.ts) skips both;
  a recolouring merge keeps a covered square emoji (`Span.emoji`). Left:
  1.15.0 offers no colour list after `==` when a colour emoji already
  follows, which Lumiere's suggestion does not check (round or square).
  Unit tests: highlight-colours and livePreview inline tests.
- **Insert Table: left for a live re-check.** 1.15.0's `insertTable` puts
  the table after the line of the main selection's anchor and the caret at
  `e + r.length + 1`, after the table's first `|`; Lumiere uses the `from`
  line and the table's start. The 2026-10-17 probe that "matched" does not
  contradict the read: its notation writes the caret as `|`, so `||     |`
  reads the same with the caret before or after the first pipe, and the unit
  test built from it (obsidian-commands, "a new table goes after the line…")
  passes at either offset. What a user sees differs from the offset alone:
  with the editor focused, Obsidian's table widget takes a selection
  anywhere in the table into the first cell (`receiveSelection`, through
  `placeCursorInCell` from just before the table), while Lumiere's outer
  caret opens no cell at either offset (only Vim's entry does). Matching it
  means deciding whether Insert Table should open the first cell, which
  needs Obsidian running; nothing changed. PARITY's insertTable rows say so.

Documentation: CAPABILITIES (formatting and dialect rows). Checks for the
whole branch: the Markdown package's unit tests (3,742 pass), typecheck,
ESLint and Prettier. Not run here (other agents share the machine): `pnpm
test:browser`, `test:quality`, `test:vscode`. No browser spec runs the
changed commands (searched for their command IDs).

## Link keys and clicks follow Obsidian 1.15.0 (#699; 2026-11-21)

Owner decision (2026-11-21), replacing #791's: Lumiere binds Obsidian
1.15.0's link keys. With the caret in a link, Alt+Enter is Follow Link
(here), Mod+Enter Open Link in New Tab (in VS Code a tab of its own in the
same group, the note staying open), Mod+Alt+Enter Open Link to Side as
before. Mod-click opens a new tab, as in Obsidian. Page Preview loses
Alt+Enter and gets no other key.

Read in Obsidian 1.15.0's shipped code (behaviour only, nothing copied):
`editor:follow-link` (Alt+Enter, line 135851), `editor:open-link-in-new-leaf`
(Mod+Enter, line 135876) and `editor:open-link-in-new-split` (Mod+Alt+Enter,
line 135938) call `triggerClickableToken` with `false`, `"tab"` and
`"split"`. Clicks go through `onEditorClick` (lines 122713–122787, on click
and on mousedown, line 122201) and `Keymap.isModEvent` (line 64203): in Live
Preview a plain left click on a rendered link follows it in the same tab
(Alt- or Shift-click alone do not); Mod-click opens a new tab, Mod+Alt-click
a split, Mod+Alt+Shift-click a new window, and a middle click, taken on its
press, a new tab. In Source mode only Mod-click (in place; with Shift a new
tab) and a middle click follow. The Page preview plugin has no command.

What changed:

- `follow-caret.ts` (links) holds the three commands, their keys in the
  editor's keymap and the `links` service. The keys follow what the commands
  follow (links, reference links, tags through `links/followToken`), for a
  collapsed caret in the focused editor, and stop the event so VS Code's
  binding does not run a second time. The commands act on the active editor
  (a table cell's included) and do nothing while the focus is in a field of
  the note (a property, the Vim prompt, a dialog): VS Code runs them for keys
  such a field left alone. `links.follow(view, place)` takes the place;
  table cells bind the same three keys.
- The manifest binds Alt+Enter and Mod+Enter, scoped as #791 scoped the
  others (`activeCustomEditorId`, the plugin, `lumiere.markdown.editorFocus`);
  `pnpm contributions` regenerated package.json.
- `placeOfClick` (clicks.ts): Mod opens a tab, Mod+Alt the side (Mod+Alt+Shift
  too: no windows), a middle click a tab, followed on its press; `auxclick`
  is prevented on links. A plain click still reveals the source (BH-020,
  owner decision, not reopened); a plain click on a link rendered as HTML
  follows here, as before.
- Page Preview drops its Alt+Enter listener. **Preview Link at Caret**
  (`lumiere.markdown.previewLink`, `page-preview:preview-link`, no key)
  previews the rendered link at the caret, so the preview stays reachable
  from the keyboard and the Command Palette.
- Outside VS Code nothing changed in host-node: its navigation ignores the
  place and the app and DSH open every followed link in a tab of their own
  (or show the one it is in), so a new tab there is what any follow does.
  Documented in the links README.

Documentation: CAPABILITIES (links, pagePreview, Hotkeys), DESIGN §14 and
§16, PARITY (link click rows, followLink, openLinkInNewTab, openLinkToSide,
previewLink, the key audit row), MANUAL_TEST_PLAN (links, pagePreview,
quickSwitcher, command rows), the links and pagePreview READMEs,
OBSIDIAN_KEYS, OBSIDIAN_REVEAL_RULES and ARCHITECTURE's link gaps.

Tests: unit tests pin the keys and places (test/unit/features/link-keys.test.ts,
table-links.test.ts), the click places (test/unit/links/clicks.test.ts), the
caret guards and lookup (src/plugins/links/links.test.ts,
src/plugins/pagePreview/caret.test.ts) and the contributed keybindings
(test/unit/settings/editor.test.ts). The browser spec
test/browser/follow-link-keyboard.spec.ts now presses Alt+Enter as well as
Mod+Enter (owner decision covers updating it); link-clicks.spec.ts's comment
follows Mod-click. Checks: `pnpm test` (all packages), typecheck, ESLint,
Prettier and `pnpm contributions --check` pass. Not run here (a real VS Code
suite was running on the machine): `pnpm test:browser`, `test:quality`,
`test:vscode`.

## `main` is the VS Code extension only (owner decision, 2026-11-21)

The owner decided that `main` ships the VS Code and Cursor extension and
nothing else. `packages/host-node`, `packages/host-web`, `packages/app`,
`packages/dsh` and `apps/` (the desktop, web and iPad apps) left `main`. They
are preserved, frozen, on the branch `hosts-snapshot-2026-11-21` at
`db1a5aaf`, which takes no further merges from `main`
(docs/HOSTS_PLAN.md on `main` is now a pointer to it).

What stays: the extension (`src/`, `test/`), `packages/core`,
`packages/agents`, `packages/markdown`, `packages/pdf` and `packages/ink`.
Nothing in them depended on the hosts. The host services in
`src/shared/host` remain the seam between the plugins and VS Code.

The sections above that describe work in host-node, DSH, the app, the
desktop app or the iPad are history: that code is on the snapshot branch.
Current documents (CAPABILITIES, DESIGN, the plugin READMEs,
MANUAL_TEST_PLAN, PARITY) no longer describe behaviour outside VS Code.

Kept on `main` because removing them could change behaviour or they are
part of the host-service contract (listed, not removed): the
`@workshop/markdown/portable` and `./node` entries and the layers tests
that keep them free of VS Code and Node built-ins; manifest `needs` and
`host-needs.ts`; `PanelShell.scriptsByNonceOnly`; `mergeDiskChange` and
`diskChangeConflicts`; the chrome inset and the soft-keyboard check in the
webview; the web-worker variant of the workers; the `sketch` plugin, which
waits for an `ink` service VS Code does not provide; and in Lumiere PDF the
`portable` and `viewer-page` entries and the `slim` toolbar mode
(`PAGE_TOOLBAR`).

## Sketches and `packages/ink` leave `main` (owner decision, 2026-11-21)

The owner decided that the `sketch` plugin (drawing with Apple Pencil in a
note) and `packages/ink` (the sketch file format, its outlines, the `ink`
host service and the web canvas) leave `main` as well. Only the iPad,
desktop and web apps provided an `ink` canvas, and they left in the record
above, which kept the plugin because it merely waited for the service. In
VS Code and Cursor it never started, yet its setting
`lumiere.markdown.plugins.sketch.enabled` ("Draw with Apple Pencil in a
note…") still showed in the Settings editor. Both are preserved on the
`hosts-snapshot-2026-11-21` branch (docs/HOSTS_PLAN.md).

Removed: `src/plugins/sketch` and its unit tests, its manifest in the
catalog, its precedence in `plugin-order.ts` and its deferred window
feature; the `ink` option of `BootstrapOptions`, the `InkService` export of
`@workshop/markdown/portable` and `ink` among the root services of the
plugin graph; the `@workshop/ink` dependency; `packages/ink` and its entries
in the root typecheck, the test runner and `eslint.config.mjs`. `pnpm
contributions` drops the setting, the Insert Sketch command and its menu
item, which a `when` clause had always hidden in VS Code.

No settings migration: a value left in a user's settings.json is shown by
VS Code as an unknown setting and read by nothing, since every
`plugins.<id>.enabled` read goes through a manifest. A `*.sketch.svg` file
in a vault is an SVG and still shows as an image through `embeds`.

Kept: the iPad-era hooks the record above lists (the soft-keyboard check,
the chrome inset, the `portable` entries) serve more than sketches; and
the `resources/changed` event (drop resolved resource URLs after a file is
rewritten), whose only emitter was the sketch plugin but which `resources`
and `embeds` still listen to as a general invalidation hook.

## Images show their source at the caret, as in Obsidian 1.12 (owner request, 2026-11-21)

Owner request (2026-11-21): in Live Preview, show an image's source when
the caret is on it, as Obsidian 1.12 and earlier did, reversing the
Obsidian 1.13 behaviour adopted in "Image editing and suggestion keys from
Obsidian 1.13 — 2026-10-17" and "Footnote popover and images that stay
rendered" (images rendered whatever the caret did; source only after Enter
or Tab on a selected image). A deliberate difference from 1.13+, recorded
as such in docs/OBSIDIAN_REVEAL_RULES.md ("Intentional divergence:
images"), PARITY, CAPABILITIES, DESIGN §11.3 and the embeds README.

- Rule: an image (`![[a.png]]`, `![[a.png|100]]`, `![alt](a.png)`, a
  `data:image` URL) reveals by rule 1 like any inline element: touched by
  the caret or a selection, each of several carets; images join chains of
  abutting elements again (`collectInlineChains` no longer skips them).
  With or without focus since the second review round (below); the find
  bar's match still reveals one (#791), now with the image kept too.
- Placement reuses #798's machinery: an image alone on its line is a
  `reveal` block with `editingPreview`, so
  Live Preview draws the image as a block below the source line; an image
  in text is drawn again just after its source through
  `InlineContext.widgetAfter` (`embeds/image-reveal.ts`). The inline
  renderer asks Live Preview's `revealedSourceBlocks` (only for an image on
  a line a selection touches) so a block image is not drawn twice, including
  for a caret on the line's trailing spaces. Without a caret on an image
  nothing new is built: one more cheap reveal test per drawn image.
- Click: unchanged selection and keys (outline, `+`/`=`/`-`, `0`, Space,
  Enter, Tab, Backspace/Delete, Escape), the caret at the image's start, so
  its source shows while it is selected. Nothing moves between mousedown and
  click: the pointer freeze holds every reveal until the release (unit test,
  and measured in the browser harness: the image's top identical at
  mousedown, mouseup and click). On release the source appears above a block
  image; `embeds/image-click-pin.ts` scrolls the note by the shift so the
  image stays under the pointer (without it, a double-click near the
  image's top edge hit the source line and the inspector did not open). An
  image in text moves right by its source's width; see the second review
  round for its double-click.
- Arrow keys no longer select an image: ArrowRight/ArrowLeft move through
  the shown source as through a link's (removed from the selected-image
  keymap and its capture-phase keydown); Up/Down and Vim `j`/`k` enter a
  block image's source line as any revealable block.
- Other embeds (notes, PDFs, bases, other files) are unchanged: they reveal
  their source on touch, with or without focus, with nothing drawn after.

Tests: new `test/unit/embeds/image-reveal.test.ts` (inline and block
placement at every caret offset, trailing spaces, focus, chains, a
selection over two of three images, two carets, note embeds unchanged, the
press freezing the reveal until release, `+`/`=`/`-`/`0` with the source
shown, arrows) and `src/plugins/embeds/image-click-pin.test.ts`; in
`test/unit/livePreview/reveal-plugins.test.ts` the shared inline reveal test
no longer exempts images and the find-bar test now pins focus and the find
match for inline and block images. The unit fixture's Live Preview fake
gains `revealedSourceBlocks`. No browser spec pinned "images stay rendered
under the caret", so none changed; the affected specs pass unchanged
(below). A throwaway browser probe (not committed) checked a block and an
inline image: a stable press, the source after release, the pinned block
image, a double-click near its top edge opening the inspector, `=`/`-`
writing the size in the shown source, Enter then Escape, ArrowRight from
the selected image moving one character, Up/Down entering the block,
blur hiding the source, and Vim `=` and `l`.

Checks: `pnpm check` (Prettier, ESLint, typecheck, every unit suite,
contributions) passes; the browser specs image-selection-chrome,
selection-inline, image-remount-height, inline-image-remount-height,
html-media-remount-height, note-embed-remount-height,
embed-under-tall-props and vim-caret-geometry pass (22). Not run here: the
full browser suite, `pnpm test:quality` and `pnpm test:vscode` (the owner
runs those).

Open for the owner: the pin needs room to scroll and may leave the source
line above the pane's top when the image was near it; an inline image
still moves along its line on release (its double-click is handled, see
below).

Review fixes (PR #806 review, 2026-11-21), each with a unit test that
failed before it:

- A block image's line may end in spaces, which its block covers
  (`![[a.png]]  ` is a block over 0–12, the embed 0–10), so its image drawn
  below the revealed source stood at 12, outside the embed: the selected
  outline, the inspector key, the resize width and the click pin found no
  image, and a click on it selected nothing. Abutting inline images
  (`![[a.png]]![[b.png]]`) share a position, the end of one and the start
  of the other, so a click on one selected both. `embeds/image-anchor.ts`
  now finds the embed a drawn image shows from where CodeMirror reports it
  (the start of its widget): a block image is its line's only image, an
  image drawn in place of its source starts there, and one drawn after its
  source (marked `md-image-after-source`) ends there.
  `image-anchor.test.ts`.
- The click pin now carries its range through edits made while the button
  is down. `image-click-pin.test.ts`.
- An image alone in a list item or quote line (`- ![[a.png]]`,
  `> ![[a.png]]`) is a block in Lumiere, so its revealed image is drawn
  below the source; the rules now say so (they said inline). A task
  item's image stays inline. Obsidian 1.12's placement there was not
  measured.
- New coverage: Up and Down entering a block image's source line, plain
  motion leaving it, Escape leaving it (`image-reveal.test.ts`).

Second review round (PR #806, 2026-11-21), each with a test that failed
first:

- **Double-click on an image in text (CI failure of
  `image-selection-chrome.spec.ts`).** Reproduced locally with the CPU
  slowed down eight times (a throwaway copy of the spec): the inspector
  opened and closed at once. Opening it moves the focus to the dialog;
  with the reveal tied to the editor's focus, the source hid, the image in
  text was drawn again by a new widget, and the inspector, which lives
  with the image it opened from, closed. The unthrottled run passed only
  because its assertion caught the dialog in the moment before it closed.
  Fixed at the cause: images now reveal with or without focus, as links
  do (the ⤢ button takes the focus too). Display math keeps its focus
  rule; its preview has no controls. And a person's double-click on an
  image in text still has its first click reveal the source, which moves
  the image along its line, so the second press misses it:
  `embeds/image-double-press.ts` takes a second press that the browser
  counts as a double-click (`detail` 2, within 800 ms and 12 px of the
  first), missing the image the first press selected while it is still
  selected, as a double-click on that image, opening its inspector instead
  of selecting a word (a second press that hits the image is left to its
  own `dblclick`). Rejected: delaying the reveal for the double-click
  interval, which would make the source appear late on every click and
  needs a hold in Live Preview's reveal. The block image's pin now also
  waits up to 400 ms after the release for the image's move (its drawing
  below the source may come a frame later; `redrawn` from the selection
  chrome's mutation observer measures again), and ends when the caret
  leaves the image or the note changes.
  `image-double-press.test.ts`, `image-click-pin.test.ts`,
  `image-reveal.test.ts` (focus leaving keeps the drawing), and the spec
  now checks that the inspector is still open 300 ms later. Checked with
  the throwaway specs: a person-like double-click (two presses 150 ms
  apart) on an unselected image in text, at normal speed and six times
  slower, opens the inspector, which stays open, with no word selected.
- **Up and Down into an image after a prefix.** A block can start after a
  list, quote or indentation prefix on its line (`- ![[a.png]]` is a block
  from 2), and `verticalBlock` put the caret at the line's start, which
  does not touch the block: the image stayed drawn and the next press
  skipped it. It now lands at `max(line start, block start)`, for every
  revealable block (quoted or listed math and code too).
  `image-reveal.test.ts` covers `- `, `1. `, `> ` and two spaces, and a
  task item's image, which stays inline and is reached by plain motion.
- **Images in rendered blocks.** The list of hosts whose images are not
  image embeds named `.hybrid-Callout`, `.hybrid-Blockquote`,
  `.hybrid-BulletList` and `.hybrid-OrderedList`; the callout's class is
  `hybrid-callout` and no renderer draws the other three (only
  `.cm-table-widget` was right). A click on an image in a rendered
  callout's first line was taken as an image selection. `image-anchor.ts`
  now accepts a block image only inside an embed's own block
  (`hybrid-block hybrid-embed`). `image-anchor.test.ts`.

Checks: `pnpm check` passes; browser specs image-selection-chrome
(`--repeat-each 5`, 10 passed), selection-inline, image-remount-height,
inline-image-remount-height, html-media-remount-height,
note-embed-remount-height, embed-under-tall-props, vim-caret-geometry
(20), and for the motion change editing, stable-blocks, vim-block-motion,
math-vim-click and tables-vim (37 + 57, with the specs above). Not run:
the full browser suite, `test:quality`, `test:vscode`.

Follow-up (owner-approved review nit, after #806 merged; #807): the click
pin could fight the reader's scroll. When a release left the image where
it was (an image already selected, its source already shown), the pin
stayed for its 400 ms, and a scroll within them, followed by a redraw, was
undone. The pin now ends at the image's first drawing after the release,
moved or not (only a release that has not drawn the image yet keeps it
waiting), and corrects nothing once the note's scroll position differs
from the one at the press, whatever changed it: a wheel, touch, keys, a
scrollbar drag, an overlay scrollbar, sticky scroll's `scrollBy`,
CodeMirror keeping its own anchor. A first version listened for the
reader's input (wheel, touch, keydown, `pointerdown` on the scroller); the
review showed that Blink sends a scrollbar press as `mousedown` with no
`pointerdown`, macOS overlay scrollbars send only `scroll`, and other
plugins scroll with `scrollBy`, so it compares positions instead (read in
the measure phase). Tests in `src/plugins/embeds/image-click-pin.test.ts`:
a release that leaves the image in place, a scrollbar drag, an overlay
scrollbar, a `scrollBy` from another plugin, and a scroll during the press
(the last two tests failing before; one older test now models "not drawn
yet" as no image, rather than an unmoved one). Checks: `pnpm check`;
browser specs image-selection-chrome and image-remount-height pass; a
throwaway probe confirmed a clicked block image still stays under the
pointer and a double-click near its top edge opens the inspector.

## Table sort keys do not depend on the cell being edited (#808; 2026-11-21)

Review finding on #797/#799. The sort keys (the text each cell shows, as
Obsidian sorts by; "Table sort compares the shown text" above) were each
cell's `.table-cell-content` `innerText`. The cell being edited holds the
cell editor there, so its key was its Markdown (`**z**`) while every other
row gave its rendered text (`a`): sorting from a formatted cell that was
open ordered `**z**` before `a`, and from the header `a` before `**z**`.

- `tables/sort-keys.ts`: a key is the element's text only when the element
  shows a finished rendering of the cell's current Markdown
  (`TableContent.finishedSource`); the cell being edited, a cell still
  rendering or one showing older text is rendered for the sort through the
  same render service (`TableContent.renderedText`), into a probe in the
  cell's wrapper that is laid out (so `innerText` reads alike) but clipped
  out of sight, and removed at once. The cell editor stays open, with its
  selection; nothing is written before the sort's own edit, so one Undo
  still takes the sort back.
- The sort is asynchronous now (a render pass may wait on its pre and post
  processors). `withShownText` drops a sort whose table changed while its
  keys rendered, since they no longer describe its rows; the controller
  also drops one for a table that was torn down. The menu and the palette
  command wait for it, so a failure still shows on the table.

Tests, each failing before the fix: `sort-keys.test.ts` (the same order
from the edited formatted cell, the header and no cell; only the edited
cell is rendered; a stale or still-rendering cell is rendered; one edit,
one undo; a table edited meanwhile is left alone) and a grid-level case in
`cell-reuse.test.ts` (a real `TableGrid` and `TableContent` on the fake DOM:
keys `name, z, a` whichever cell is edited; the probe is removed).

Native check with a throwaway browser spec (not committed): in the browser
harness the palette's **Table: Sort Ascending** with the caret in the open
`**z**` cell wrote `**z**, a` before the fix and writes `a, **z**` now,
the cell editor staying open; Ctrl+Z restores the note in one step. The
menu path (right-click the open cell, Sort by column A to Z) gives the
right order and one-step undo too, but did before as well: in the harness
the menu click closes the cell editor before the sort runs. Not checked in
VS Code itself.

Checks: `pnpm check`; browser spec tables-parity. Not run: the full
browser suite, `test:quality`, `test:vscode`.

## Inline decorations follow the focus field (#809; 2026-11-21)

Review finding on #797/#798. `$$` math reveals only while the editor has
focus, read from the `editorFocus` state field. The block decorations
invalidate on a change of that field (`invalidation.ts`), but HybridInline
rebuilt only on CodeMirror's update flags and a new tree, renderer list,
unresolved-link set, render revision or reveal freeze. `initialFocus`
(`editor-focus-tracking.ts`) reports a focused editor that Live Preview is
installed into with a transaction carrying only `setEditorFocus`, for
which CodeMirror sets no `focusChanged`; the caret inside `a $$x^2$$ b`
then kept the typeset formula, with no source or preview, until some other
update (a caret move, a scroll) rebuilt the decorations.
`shouldRebuildInline` now also compares the `editorFocus` field between
the update's start and end states, as the block path does. A real focus
change may now rebuild the inline decorations twice (CodeMirror's focus
update and the effect's transaction), as the block decorations already
are; nothing else changes.

Tests in `test/unit/math/editing-preview.test.ts`: HybridInline on a
minimal view whose focus reaches the state only through `setEditorFocus`
(same document, selection and tree; `focusChanged` false) shows the
formula's source and preview after `true`, and the typeset formula again
after `false`; it failed before the fix. A control: an effect that leaves
the field as it was, and an empty update, keep the same decoration set.
Not reproduced natively: the path needs Live Preview turned on in an
editor that keeps its focus, which no default key does.

Checks: `pnpm check`; browser specs editing, math-vim-click,
math-remount-height, keyboard-widget-input, stable-blocks and
selection-inline (64 passed). Not run: the full browser suite,
`test:quality`, `test:vscode`.

## Rename Heading: links get the heading's shown text (#811; 2026-11-21)

Since #787 Rename Heading accepted brackets and pipes in a name and wrote
links with the name as typed, link-breaking characters as spaces, as
Obsidian 1.15.0 does (its modal near line 87580 writes the name through the
same replacement; behaviour only). Lumiere's metadata reads a heading's
text as shown (`headingLabel`: `New [[Target|Alias]]` is `New Alias`,
`[Label](url)` is `Label`, `![alt](a.png)` is `alt`), and links resolve
against that text, so a link rewritten to `[go](#New%20Target%20Alias)`
reached nothing (`noteFragment`, `resolveNavigationTarget`).

`renamedHeadingFragment` (`heading-rename.ts`) now reads the renamed
heading's text from the renamed note's own metadata and writes links'
subpaths from it (`headingSubpath`, unchanged), once per rename
(`RenamedHeading.subpath`), for the note and every linking note. It keeps
the subpath only when `noteFragment` on the renamed heading's line reaches
the heading and the subpath is not an `L` line range, which
`resolveNavigationTarget` reads as lines (that rule moved, unchanged, to
`noteLineFragment` in `src/shared/native-links.ts`, so both read it from
one place). Otherwise `headingNameProblem` refuses the name in the prompt
and the command checks again before editing: nothing left for a link
(`#|^`, `![](a.png)`), `L12`, or a `%` that starts an escape (`a%41b`).
A name an earlier heading already has is taken (owner decision,
2026-11-21), as Obsidian takes it: the check reads the heading's line
alone, and links then reach the first heading with that text, as
Obsidian's do. The heading's current name always passes the prompt. The heading and the note's own links are still one edit, one
undo step.

Validation: `test/unit/linkUpdates/rename-heading.test.ts` runs the
command with `memoryVaults` and checks, for `New [[Target|Alias]]`,
`[[Target|Alias]]`, `[Label](target)` names, `![alt](img.png)` and
`![[img.png]]` names and mixed formatting, with a plain name and an
unaliased `[[Target]]` as controls, that the heading's metadata text is the
shown one and that every rewritten link in the note and in a linking note
(Markdown links, wikilinks with and without an alias, an embed) resolves
through the vault's resolver, `noteFragment` and `resolveNavigationTarget`;
the note takes one edit and the linking note is saved; refused names leave
both notes as they were; a name an earlier heading has renames, and its
links reach that first heading. These failed before the fix. `heading-rename.test.ts`
(updated for the new validator) and `native-links.test.ts`
(`noteLineFragment`). `pnpm check` passes. Not run: `test:browser`,
`test:quality`, `test:vscode`.

## Cmd+Option+F in Vim Insert opens Replace (#817; 2026-11-21)

Review finding (#817): with Vim on, in Insert mode, macOS Cmd+Option+F, the
Replace key added on 2026-11-21 ("Obsidian 1.15.0's default editor
hotkeys"), ran the Insert-mode backspace instead. The capture-phase find
keys (`find-keys.ts`, BH-045) sent every `"replace"` action to
`onInsertCtrlH` while Vim was in Insert mode, on the reading that "replace"
meant Ctrl+H. Since Cmd+Option+F, and Cmd+H on macOS, also map to
`"replace"`, `webview.ts` ran `deleteCharBackward` and the note lost the
character before the caret; Replace never opened. The #817 report predicts
this from the source and did not observe it in a native window; the cause
is in code that a capture-level unit test reaches.

Fix: the Insert-mode exception is the chord it was written for.
`keepFindKey` takes it only when the keydown is Ctrl+H itself (`ctrlKey`,
no `metaKey` or `altKey`, key `h` or physical keyCode 72, as
`findActionFor` reads H). Every other Replace chord opens Replace in Insert
mode as it does in Normal mode. Consequence worth knowing: on macOS Cmd+H in
Insert mode now opens Replace too (it deleted before). The application menu
usually takes Cmd+H first, so the page rarely sees it; on macOS Ctrl+H is
not claimed by the capture at all (it needs Cmd there) and reaches the
editor's own keymap, as before. No change outside Insert mode, for native
INPUT and TEXTAREA targets, or for Ctrl/Cmd+F.

Tests that failed first, in `find-keys.test.ts`, at the capture-listener
level with a fake Document and the real `keepFindKey`: macOS Cmd+Option+F in
Insert mode (key `ƒ` with keyCode 70, plain `f`, and a non-Latin layout's
keyCode 70) opens Replace and deletes nothing; Cmd+H on macOS in Insert mode
opens Replace and Ctrl+H on macOS is left unclaimed. Controls that held
before and after: Ctrl+H in Insert mode on Windows and Linux still deletes
backward (`h`, `H`, keyCode 72) while Ctrl+F stays Find; outside Insert mode
every Replace chord opens Replace; native INPUT and TEXTAREA keep both keys
in Insert mode.

Checks: `pnpm check` passes (markdown 3779 tests). One earlier run failed
the PDF package's "a dark page drawn in slices is the page drawn at once"
(`packages/pdf/test/unit/dark-page-engine.test.ts`), a timing test, while
other worktrees' suites shared the machine; it passed on a rerun. No
browser spec covers these keys (the editing spec only clicks the find bar's
Replace all), so none was run; not run: the full browser suite,
`test:quality`, `test:vscode`.

## Outline: a drop refuses rows of text the outline has replaced (#818; 2026-11-21)

Defect (source-level, from the issue's callback chain; no native drag was
reproduced): a heading row's id is a sibling ordinal (`1`, `0/2`), and VS
Code's drop hands `OutlineSource.drop` the row object picked up when the drag
began. If another writer edited the note and the 300 ms refresh replaced the
outline's map and text before the drop, the old id resolved against the new
map to another heading (B's id `1` became A after an `# X` was prepended),
and the mover's check (document text equals the text it was given) passed,
because the text it was given was the refreshed one. A moved the wrong
section, as one edit.

Decision: bind each row to the text it was built from, and refuse a drop
whose dragged or target row is of an older text. `OutlineSource` counts a
`revision`, bumped in `set` when the URI or the text differs from the
current one (a refresh that finds both unchanged keeps it, so a no-op
refresh during a drag does not spoil it), and stamps it on every row as the
third argument of its click command (`[uri, offset, revision]`; the click
handler reads two). A drop checks both rows against the current revision
before it resolves any id; a stale one calls `SectionDrops.refuseStale`,
which shows the existing "The note changed while the heading was dragged.
Try again." message, and nothing moves. The mover's own guard (document
text equals the outline's text, for typing since the last refresh) stays.
`sectionMover` now returns `{ move, refuseStale }` (`SectionDrops`) instead
of a function, so the message stays in `section-drag.ts`.

Why this and not the alternatives:

- Comparing a row's own label and offset to the heading its id now names
  would need no new state, but passes when another heading has the same
  title at the same offset (a second `# N` at 7 dragged, seven characters
  prepended, the first `# N` is now at 7 with id `1`); the test
  "an equal-length edit above does not pass a duplicate heading off"
  pins that.
- Invalidating transfers when the tree refreshes, in `src/host`'s adapter,
  would put the policy in the host (AGENTS.md: a Markdown fix goes in the
  plugin), have no message to show, and refuse a drag across a refresh that
  changed nothing.
- A `WeakMap` from row object to revision would depend on VS Code handing
  back the same objects; a row's own data survives either way.

Unit tests that fail without the guard (`section-drag.test.ts`, the real
mover behind a real `OutlineSource`): the issue's sequence (drag B, prepend
X, refresh, drop below the last row) applies no edit and informs once; a
fresh dragged row dropped on a target row from before the refresh moves
nothing; rows kept across a visit to another note move nothing; the
duplicate-heading case above. Guards that pass either way: a refresh with
unchanged text keeps the drag valid (one edit, no message); a drop on
another row moves the right section in one edit (one Undo); the last
section dropped below the last row stays a no-op without a message.

Checks: Prettier, ESLint, typecheck and `contributions --check` pass, and
every unit suite passes (core and root 93, agents 50, Markdown 3781, PDF
939). On a machine loaded past 30 by other runs, `pnpm check` stopped twice
on one wall-clock test outside this change
(`editor/slow-vault-ready.test.ts`, a 100 ms budget: 112 ms under that load,
7 to 10 ms alone three times); the Markdown suite run on its own passed in
full. Not run: `pnpm test:browser`, `test:quality`, `test:vscode` (not
asked for here). The native check the issue lists (an external edit during a
real drag, then one-step Undo) is open: whether VS Code cancels a held drag
on refresh is unverified.

## Follow Link in a table cell reads the note's reference definitions (#822; 2026-11-22)

Reported while reviewing #801. With the caret in `web` in the cell
`[web][r]` of a table, and `[r]: https://example.com` below the table,
Alt+Enter, Mod+Enter and Mod+Alt+Enter (and the three commands from the
Command Palette) found no destination. A cell editor's document is the cell's
text alone, `links.follow(view, place)` read the definition from `view`'s
text, and so did the commands, which act on the view `editor/activeView`
answers with: the cell's. A definition cannot be written in a cell, so the
cell never had one.

Fix. The caret's link is still read from the text the caret is in; only the
reference definitions come from the note.

- `referenceLinkAt` and `caretLinkAt` (links/caret-link.ts) take an optional
  `note`, the text the definitions are read from, `text` itself when omitted
  (a note's own editor, Source mode and Live Preview, parses once as before).
  Reading the label and finding its definition are now two functions.
- `links.follow(view, place, note)` passes it on. The tables plugin's cell
  keymap (tables/cell-editor.ts) passes `outer.state.doc.toString()`, the
  outer editor's document at the key, through the optional `links` service it
  already injects; it reaches Links through that service only. The outer
  document carries every edit the cell has made, because the cell projects
  each change into it; the definitions are outside the cell, so a cell edited
  after the outer document was last written still resolves its new link.
- The three commands pass `ctx.editor.view`'s text when the active view is
  not that editor (a cell's): Tables answers `editor/activeView` only with a
  cell of its own `ctx.editor.view`, the editor Links runs in.

Unchanged on purpose: an inline link, a wikilink or a bare URL in a cell
follows as before and wins over a reference; a label the note does not
define, and a shortcut `[label]`, are still not followed; text in the cell
that looks like a definition is not one (the note decides); a full-note
Source or Live Preview editor reads its own text.

Tests, each failing before the change: `referenceLinkAt` and `caretLinkAt`
with a cell's text and the note (src/plugins/links/links.test.ts); the three
keys in a cell with a definition outside the table, a cell edited past what
the note holds, an undefined label, and an inline link with and without a
definition in the note (test/unit/features/table-links.test.ts); the three
commands with the cell as the active view (test/unit/features/link-keys.test.ts).
Not run: a native key press in VS Code, `pnpm test:browser`,
`test:quality`, `test:vscode`.

## Tweets embed as in Obsidian 1.15.0; the site cards and YouTube go (owner decisions, 2026-11-21 and 2026-11-22)

Owner decision (2026-11-21): the Online Videos plugin drops the site-specific
cards Obsidian does not have and embeds what Obsidian 1.15.0 embeds from a web
link, the way it does. Behaviour reference only (AGENTS.md): Obsidian's
shipped code was read (`_B` and `$3e`, `kv`, `Q5` and the resize listener,
app.js lines 98284-98354; its Reading view post-processor 99714-99730 and Live
Preview widget 141537-141566); none of it is copied. That is two embeds,
YouTube and tweets. The first version of this change built both.

Owner decision (2026-11-22), after a probe in a real VS Code window:
YouTube and X are non-essential; keep what is easy, drop what is not. The
YouTube embed is removed; the tweet embed stays. The probe (VS Code 1.147,
the test window on the built-in screen, a trusted workspace, a note with
`![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)` and
`![](https://x.com/jack/status/20)`, not kept in the repository):

- YouTube: the `youtube-nocookie.com/embed/ID` frame showed "Video player
  configuration error / Error 153 / Watch video on YouTube"; its
  `document.referrer` was empty, its ancestor origins `vscode-webview://…`
  (twice) and `vscode-file://vscode-app`, and its video `readyState` 0, paused
  at 0. As measured in 1.141 on 2026-10-09 (when the card offered no player
  for this reason): the webview page is not http(s), so its frames get no
  referrer. Obsidian's desktop app avoids it with a page of its own
  (`releases.obsidian.md/youtube`); that is not copied.
- Tweet: the widget rendered ("just setting up my twttr", with Follow, Reply
  and Copy link) in the dark theme the VS Code window had
  (`theme=dark` in its URL); `twttr.private.resize` messages arrived from
  `https://platform.twitter.com` (and `twttr.private.results`), from the
  embed frame's window, and set the frame to 225 px.

Removed (commit 1): the Spotify, SoundCloud, Vimeo, Hugging Face and npm
cards; every Bilibili card (video, bangumi, UP space, live room; an inline
Bilibili player is tracked separately in #835); the YouTube playlist and
channel cards; the extension host's title and cover lookups (`details.ts`,
`host.ts`, `bilibili.ts`, `oembed.ts`, `thumbnails.ts`, `imageData.ts` and the
rest), the `onlineVideos.details` RPC and with it the plugin's host half;
the setting `lumiere.markdown.onlineVideos.bilibiliPlayer`; and their tests,
the fake host's `details` handler and the harness's `videoDetails`. The
YouTube video card's oEmbed title and the Play here button went with them. A
link to a removed site is now an ordinary remote image, which Embeds shows as
`failed to fetch image` (a browser spec checks a Spotify, a YouTube and an
`example.com/page` link show the same).

Kept and added: from `![](link)`, a `twitter.com`, `x.com`,
`mobile.twitter.com` or `mobile.x.com` `/{handle}/status/{ID}` link (also
`/i/web/status/{ID}`, a `/photo/N` or `/video/N` suffix) is an iframe on
`https://platform.twitter.com/embed/Tweet.html?dnt=true&theme={light|dark}&id=ID`,
the theme from VS Code's body class, `scrolling=no`. Decisions from what
Obsidian's pattern matches: it takes any path and the last number in it, so a
`/photo/1` link embeds tweet 1 (the ID must follow `/status/` here); it has no
`www.`, so `www.` hosts are not matched here either. The frame follows the
widget's `twttr.private.resize` message (Obsidian: cap 1000 px, no source or
origin check); here only from a message whose `source` is that frame's window
and whose `origin` is `https://platform.twitter.com`, shape-checked (only the
fields read, each typed; the real message carries `jsonrpc`, `id` and a
`data` object besides) and clamped to 100-1000 px.

With YouTube gone nothing but tweets remains in the plugin. The id stays
`onlineVideos` (it is the setting key `plugins.onlineVideos.enabled`; renaming
it would drop users' settings); the manifest title is now "Embedded tweets",
the README says so, and the files are named for tweets (`tweet-embed.ts`,
`tweet-height.ts`; `parse.ts` is `parseTweet`).

Security (non-negotiable per the first decision), each pinned by a unit test:

- The frame is sandboxed: `allow-scripts allow-same-origin allow-presentation`
  (the player sandbox the plugin had) plus `allow-popups
allow-popups-to-escape-sandbox`, because a tweet is made of links and
  without the pair none of them opens; with it the opened page runs as an
  ordinary page. Obsidian's list also has `allow-forms` and `allow-modals`; a
  tweet needs neither (replies and likes are links) and neither is granted. No
  `allow-top-navigation`.
- `referrerpolicy=strict-origin-when-cross-origin`, `loading=lazy`.
- The URL is built from the validated ID only, then checked again against an
  allowlist of origin, path and exact query (`isEmbedUrl`).
- Only a trusted workspace gets a frame (`embedView`); Restricted Mode shows a
  static card with an Open button and nothing is loaded.
- CSP: the webview's `frame-src` is `https:` in a trusted workspace and
  `'none'` otherwise, as before this change, so it already admits the widget's
  origin only when trusted and was not widened. A unit test pins it, trusted
  and untrusted. Narrowing a trusted workspace's `frame-src` to one origin
  would also block `<iframe>` in a note's HTML (Render allows https ones), a
  separate decision for the owner.

Also: the frame's starting height (`TWEET_DEFAULT_HEIGHT`, 400 px) feeds
Embeds' height estimate; it is the same in an untrusted workspace, where the
shorter card settles on its first measure. A frame loads 100 ms after it is
made: the browser spec found the editor renders a block three times while a
note opens (32 ms from the first to the last), each time loading its frame to
drop it. With the delay each embed makes one request (the browser spec
asserts it).

Tests: unit tests for every accepted and rejected tweet URL shape, YouTube and
the other removed sites not parsing, the frame URL, attributes and sandbox,
trust gating, the allowlist, the theme, the height messages (right source and
origin, every wrong shape, the clamp), the reserved height, and the CSP.
Browser specs `online-videos.spec.ts` (3 tests, replacing the card tests) and
`online-video-remount-height.spec.ts`.

Docs: the plugin README rewritten to the template, CAPABILITIES, PARITY (a
YouTube row, "Obsidian embeds it; Lumiere does not", and a tweet row, both
"code read on 1.15.0", the tweet's with the probe; the `bilibiliPlayer` row
removed), MANUAL_TEST_PLAN, the Embeds README, ARCHITECTURE, the CHANGELOG, and
the contributed setting list (`pnpm contributions`).

Review fixes (Gemini review of #842): a render pass outlives this plugin when
the plugin is switched off, so its side effects are now tied to the plugin's
lifecycle as the callouts plugin's are: each open pass registers its cleanup in
a set that `ctx.effect` runs when the plugin stops (the cleanup aborts the
pass's signal, which removes the `message` listener and clears the load
timers, and puts the swapped images back; the pass ending runs the same
cleanup, so the second run finds nothing to do). `loadWhenSettled` and
`trackTweetHeights` do nothing for a signal that is already aborted, since
`abort` would never fire for it. Unit tests (`test/unit/onlineVideos/
pass-lifecycle.test.ts`, a small fake DOM and mock timers) fail without the fix
and pass with it.

Review fixes, round 2 (Gemini review of #842):

- Switching Online Videos off while a note held an inline tweet link
  (`See ![](https://x.com/jack/status/20) here`, drawn by Embeds' `EmbedInline`)
  left the widget blank. The stop puts the original `<img>` back, `render/
changed` bumps the render revision and the decorations are built again, but
  CodeMirror keeps the DOM of a widget that `eq` says is unchanged, and Embeds
  processes an image only in the pass that rendered it, so nothing drew it.
  (Block widgets were fine: `GuardedWidget` compares the render revision, so a
  block is drawn again.) The same held in the other direction, switching it on.
  Embeds now asks a new bail event, `render/claimedHeight(target)`, declared in
  render's `api.ts`, which Online Videos answers with the frame's starting
  height for a tweet link in a trusted workspace while it runs. An inline embed
  records the answer when it is made and `eq` compares it, so the widget built
  after the switch is a different widget and the link is drawn again (Embeds'
  own image, or the frame). Only a web address is asked about. Unit tests
  (`test/unit/embeds/claimed-embeds.test.ts`): switched off and switched on, as
  the inline widget's `eq` (they fail without the comparison), and a block as
  the control, through the real block decorations and a `refreshRender`.
- Embeds reserved a tweet frame's height for every tweet URL, even with the
  plugin off or the workspace untrusted. It now reserves what is claimed
  (`embedEstimatedHeight(source, claimedHeight)`) and the card's height
  otherwise; the cross-plugin `onlineVideos/api.ts` is gone.
- Round 3: the claim was made only in a trusted workspace, so in Restricted
  Mode it was `undefined` with the plugin on and off, and an inline widget
  compared equal across a switch: switching on never showed the "Open on X"
  card, and switching off kept the bare image. Online Videos now answers for a
  tweet link while it runs in both modes: 400 px for the frame, and 112 px
  (`TWEET_CARD_HEIGHT`, measured 111 px for a one-line title in the browser
  harness) for the card, so the claim changes with the plugin in either mode
  and the height reserved is the height drawn. Unit tests for both toggles in
  an untrusted workspace (`claimed-embeds.test.ts`, with Online Videos' real
  answer) fail with the trusted-only answer; the trusted ones stay. Unit tests for
  both, in `estimated-height.test.ts`, `claimed-embeds.test.ts` and
  `pass-lifecycle.test.ts` (Online Videos answers only for a tweet link, only
  when trusted).

Checks: format, lint, typecheck, the PDF package's tests and
`pnpm contributions --check` pass. In `pnpm check`'s one full unit-test run
five timing tests of the markdown package failed (four `fuzz: ... is linear on
adversarial input`, killed at their 20 s limit, and `each footnote definition
costs the same however many the note has`) with the machine's load average
near 45 from other worktrees' suites; they passed when run alone
(`test/unit/fuzz/*.test.ts`, `test/unit/metadata/metadata-cost.test.ts`).
Nothing in this change touches them. After the review fixes `pnpm check` passed
in full (markdown 3767 tests, PDF 939). The two affected browser specs pass.
`pnpm --filter @workshop/markdown test:quality` (9 browser budgets and the
large-vault test) and the whole markdown browser suite (486 tests) passed
before YouTube was removed; no budget was changed, and the removal only drops
a frame kind. Not run by the author: `pnpm test:vscode` (the probe above was
run by the coordinator, with the owner's go-ahead).

## Axis-locked scrolling (owner request, 2026-11-21)

Owner request (2026-11-21): when a wheel or trackpad gesture deviates only
slightly from straight up and down or sideways, it scrolls purely along that
axis; a clearly diagonal one still pans freely. In the Markdown editor
(the note's scroller and its nested horizontal scrollers) and in Lumiere
PDF when zoomed. Follows VS Code's `editor.scrollPredominantAxis`.

### Survey: how others do it

What was read, and what was not.

- **VS Code and Monaco, `editor.scrollPredominantAxis`** (read in the
  installed VS Code 1.147.0, Electron 43.8.9, Chrome 150:
  `Contents/Resources/app/out/vs/workbench/workbench.desktop.main.js`,
  `ScrollableElement._onMouseWheel`; upstream
  `src/vs/base/browser/ui/scrollbar/scrollableElement.ts`, checked against
  `microsoft/vscode` `main`). The editor option is registered with default
  `true`; its description (`out/nls.messages.json`, entry 678) is "Scroll
  only along the predominant axis when scrolling both vertically and
  horizontally at the same time. Prevents horizontal drift when scrolling
  vertically on a trackpad." Per wheel event, `Math.abs(deltaY) >=
Math.abs(deltaX)` zeroes `deltaX`, else `deltaY` (a tie goes vertical), and
  the listener is registered `{ passive: false }` and scrolls by itself. So
  Monaco decides event by event at 45 degrees, with no memory of the gesture,
  and pays for it with a main-thread wait on every wheel.
- **macOS AppKit, `NSScrollView.usesPredominantAxisScrolling`** (read in
  the SDK header `NSScrollView.h`, Xcode's MacOSX SDK, and Apple's
  documentation page for the property). Both say content that scrolls in
  both axes but "predominantly one axis at a time" should set it, that with
  scroll balls and touch surfaces the user's intention is harder to tell, and
  that when set the scroll view "will only scroll in the predominate
  direction the user is scrolling"; the default is YES (NO for apps built
  before 10.7). Neither says how the direction is chosen or that it is held
  for a whole gesture: the owner's description ("locks the axis for the whole
  gesture, decided at its start") is not in what Apple publishes, so the
  design below is ours, not a reading of AppKit.
- **Chromium.** Chromium has axis locking ("rails") of its own, and a recent
  CSS property opts out of it. The input-dev thread "Rail Scrolling" (2015)
  says touch restricts the axis in two places, gesture recognition and scroll
  bubbling, while a touchpad only does during bubbling, and that the logic is
  inconsistent between the main and compositor threads. The blink-dev Intent
  to Prototype and Ship, `scroll-axis-lock` (Chrome 153, `auto` | `none`,
  not inherited), the explainer
  (`explainers-by-googlers/scroll-axis-lock`) and Chrome's "Two-Dimensional
  Panning" guide describe the default as locking a gesture that starts with
  significantly more movement on one axis, at its start, for touchscreens,
  trackpads and mouse wheels, with no numbers. I did not read the Chromium
  source. Measured instead, with Playwright 1.65's Chromium 158 and trusted
  wheel events over a 2-D scroller (`Input.dispatchMouseEvent`, which carries
  no gesture phase): five events of (3, 20) scrolled to (15, 100), (10, 20)
  to (50, 100) and (20, 3) to (100, 15): no locking. Whether Electron 43's
  Chromium rails a real macOS trackpad gesture could not be tested here (no
  trackpad, and no event phases from CDP), so the plugin does not rely on it:
  if the browser does lock, taking the gesture ourselves changes nothing.
- **Obsidian 1.15.0** (static search of `obsidian.asar` and `app.asar` for
  "predominant", `scroll-axis-lock`, `axisLock`, `usesPredominantAxis`):
  nothing, so there is no Obsidian setting to mirror; it is a VS Code
  behaviour (CAPABILITIES says so).

### Design

- `@workshop/scroll` (new pure package, shared because neither product may
  import the other): `AxisLock.axisFor(wheelEvent)` returns `"x"`, `"y"` or
  null per event. A gesture is the wheel events with no pause of 150 ms
  (the pause Lumiere PDF already uses to tell a notch from a swipe), momentum
  included. Its first events add up (signed, so jitter cancels) until they
  cover 8 px or number three, then it is judged once: locked to the longer
  axis if the shorter is at most half of it (about 26.6 degrees from the
  axis; the owner's range was 25 to 30, and half is a ratio people can
  state), else free for the rest of the gesture. Ctrl and Cmd wheels (pinch
  and zoom) and Shift wheels return null and leave the gesture untouched;
  line and page deltas are judged by their pixels (40 and 800). Not in the
  request: fingers that land again before momentum stops are not told from
  drift by a pause, so movement across the locked axis beyond what movement
  along it cancels ends the lock at 48 px. That is the "sufficiently far in
  the other direction" CSS WG's description of browsers' locking mentions.
- Setting: `editor.scrollPredominantAxis` through the plugin's manifest
  (`nativeConfigKeys`, as `editor.lineNumbers` is read), so it applies to
  Markdown files, reaches the webview in the plugin's validated config and
  reconfigures live. No contributed setting. In PDF the host reads it beside
  `editor.smoothScrolling` (`host/viewer/preferences.ts`) and sends it with
  the view settings, `parseViewSettings` validates it in the webview.
- **Markdown: a listener that cancels only while it has something to
  cancel (the one place this departs from "a capturing wheel listener that
  prevents the default").** The quality gate "no wheel or touch listener
  makes scrolling wait for the page" (`blockingScrollListeners: 0`, which
  reads every listener on the window and the document) forbids a wheel
  listener that could cancel on the scroll path, as does the tables'
  "never cancels wheel input" rule; raising a budget is not allowed.
  Passive listeners cannot stop a drift the browser applies on its own
  thread (putting the offset back in a scroll handler shows a frame of
  drift per event). So `scrollAxisLock/wheel-rails.ts` listens to the
  editor's root, capture, passive; a straight swipe, a mouse wheel (no
  sideways delta at all) and a diagonal gesture stay that way. Only when a
  locked gesture also carries movement across its axis is the listener
  replaced by one that can cancel, until a gesture's pause after the last
  event. Measured in Chromium 158 (scratch, not committed): a listener
  added in the middle of a gesture sees its first one or two events
  uncancelable (the browser had them), and every event after that
  cancelable. While it can cancel it takes every event of the gesture:
  `preventDefault()` and `scrollBy({ behavior: "instant" })` of the part
  along the axis on the nearest scroller at or above the pointer that can
  go that way (`scroll-route.ts`, chosen once per gesture), the part across
  dropped. For the events the browser had, the scrollers that can move
  across the axis (the one the browser latched included) are put back where
  they stood, in a frame of their own per event.
- Integration, not a fight: a vertical gesture over a wide table scrolls the
  note and never pans the table (the table was the latched scroller, so what
  its first events moved is put back); a sideways one scrolls the table, and
  the note does not follow the stray vertical. `tables/diagonal-wheel.ts`
  (the passive listener that gives the note the vertical part of a diagonal
  the table latched) ignores a wheel that was cancelled, as does the
  pinned headings' wheel forwarding (`stickyScroll/view.ts`), which
  already cancels and scrolls the note itself. The note's own scroller
  rarely scrolls sideways (`EditorView.lineWrapping` is always on), so
  nested scrollers (tables, mermaid, math, embeds) are where this shows; the
  rule is the same everywhere in the editor.
- PDF: the Stage's own wheel binding is a cancelling listener already, so
  nothing new waits on the page. `webview/axis-locked-wheel.ts` (`LockedWheel`)
  asks the lock about the wheel and, for a locked pixel wheel with movement
  across its axis, `smooth-scrolling.ts` calls `stage.wheelBy` with the part
  along the axis and keeps the event from the Stage's handler;
  `paged-wheel.ts` does the same through `panBy`. It sits after the notch
  classifier (`WheelGesture`) so that still hears every event; mouse-wheel
  notches have no sideways part and are untouched; pinches, Ctrl/Cmd wheels
  and wheels over a note card are not taken. Paged reading and the page
  turn at the edge keep their rules; they just receive only the along-axis
  push.

Review fix (PR #846, Gemini): the first event of a locked gesture was
cancelled and then scrolled by the page in the same, still passive,
invocation. A passive listener's `preventDefault` does nothing, so over the
pinned headings (whose own non-passive listener makes the event cancelable) the
note scrolled twice: by the browser or the pins' handler, and by the page. The
page now scrolls only when its own cancel took effect
(`defaultPrevented` after the call, by the listener that was non-passive when
the event arrived); otherwise the browser, or the pins' handler, scrolls it and
the cross-axis drift is put back in a frame. A target outside the note's
scroller (the pins) now has the note's own cross-axis position held too. Tests
that failed first: `wheel-rails.test.ts` (a cancelable first event, with a
stand-in that ignores `preventDefault` in a passive listener, as the DOM does),
`scroll-route.test.ts` (a target outside the scroller) and
`test/unit/scrollAxisLock/sticky-overlap.test.ts` (the real pinned-headings
view and the rails together: one scroll per event).

### What stays imperfect

The first event or two of a locked gesture reach the browser whole, so a few
pixels across the axis can remain per swipe (measured: 4 px of a table's
position from the first of twelve events, against 28 px without the lock).
While a gesture is locked and has sideways movement, each wheel event waits
for the main thread, as in VS Code's editor. Real macOS trackpad gestures
(momentum, event phases, event rates of 8 to 16 ms) were not available to
test; the browser checks below use trusted wheel events one after another.
Not done: `scroll-axis-lock: none` on 2-D scrollers, which would keep
Chromium's own locking from catching a diagonal gesture this leaves free. The
property ships in Chrome 153; Electron 43 (VS Code 1.147) is Chromium 150, and
whether the browser's lock would fight a diagonal gesture is unmeasured.

### Tests

New unit tests: `packages/scroll/test/axis-lock.test.ts` (angles just inside
and outside the ratio, gesture boundaries by time, momentum, undecided and
jittery starts, pinch and Shift passthrough, line and page deltas, a new
swipe across a locked axis); `scrollAxisLock/scroll-route.test.ts` and
`wheel-rails.test.ts` (passive until locked with sideways movement, what it
takes, tables, units, pause, stop); PDF `smooth-scrolling.test.ts` and
`paged-wheel.test.ts` (lock, diagonal, setting off, pinch, the classifier
hears the whole gesture) and `view-persistence.test.ts` (the host reads
`editor.scrollPredominantAxis`); the sticky and table tests for a cancelled
wheel. Existing expectations changed: `view-controls.test.ts` (the parsed
view settings gain `predominantAxis`) and PDF `wheel-lifecycle.spec.ts`,
which sent a vertical, a sideways and a diagonal wheel in one instant: they
are now separated by the 150 ms that ends a gesture, with every assertion
as before.

Checks: `pnpm check` (format, lint, typecheck, every unit suite,
contributions) passes; it found, and the same branch fixed, the lifecycle
test (a plugin with no editor extension is listed in `noEditorExtensions`)
and the manual and parity inventories (`scrollAxisLock` rows); two timing
tests (`fuzz: rows.diffRows`, the vault indexer's cold start) failed once while
other worktrees' suites loaded the machine to a load average of 57 and passed
on a rerun. Browser: the Markdown specs tables-scroll, tables-native-scroll,
tables-cell-click, vim-status-scroll, blank-body-large-properties,
outline-jump-top, sticky-tall-properties, build and core (37 passed), and the
PDF specs trackpad-scrolling, zoom-smoothness, paged-every-input, paged-view,
smooth-motion and wheel-lifecycle (190 passed, then 172 more after the
wheel-lifecycle change). `pnpm --filter @workshop/markdown test:quality`, once:
its nine browser checks pass, including "no wheel or touch listener makes
scrolling wait for the page" (budget 0, unchanged) and the scroll smoothness
checks, and the large-vault check passes. Not run: the full browser suites and
`test:vscode` (the owner runs it; the change adds a setting to `package.json`
and runs in the webview).

## A bare link to a hidden file names one file to a click and a preview (#823; 2026-11-21)

Review finding on #779's disk fallback. With `.hidden.md` both at the vault
root and in the note's folder (`notes/`), neither in the index, a link
`[peek](.hidden.md)` in `notes/Note.md` previewed `notes/.hidden.md` and a
click opened the root's. The preview asked `linkLocation(link, false)`: a
bare name is the source note's neighbour. The click asks
`linkLocation(link, true)` because `mayCreateNote` lets a basename Markdown
link make a note, and `create` also chose where to look: the vault root only.

- Rule: whether a click may make a note no longer changes which existing
  file a link names. `linkLocation(link)` has no `create` argument and is
  the one lookup order, for `host/navigation.ts` (`resolveNavigation`) and
  the resources plugin's disk fallback (`locateOnDisk`); where a missing note
  is made is `creationLocation(link)`, asked only after no candidate exists.
  Both are pure, in `src/shared/link-location.ts`, and both stay exported
  from `host/portable.ts`. Containment is checked for every candidate as
  before (`contained` for the click, `containedStat` for the preview).
- Order for a bare name: the note's folder, then the vault root. The
  neighbour first is what the helper documented and what two tests pin
  (`Open image file for a Markdown embed resolves the sibling, not the
vault-root twin`; Markdown links are left to navigation for the neighbour).
  The vault root second keeps what a click on a bare `.md` link already did
  when only a root file existed (`create` made the root the one candidate),
  and without it that click would have made a second note in
  `newNoteFolder` beside the root's. `./` and `../` are the note's folder only,
  `/` the vault root only, other paths with folders the vault root then the
  note's folder, as before.
- Behaviour changes for a click, recorded: a bare `.md` or extensionless
  link with a file beside the note and a twin at the root opens the file
  beside the note (it opened the root's); a bare link to another extension
  (`[x](image.png)`) with only a root file now opens it (it did nothing).
  A bare link with no file anywhere makes the note where it did.
- Not changed: the index's own pick for a file it lists. For a bare Markdown
  link with twins the index prefers the root file
  (`vault.resolveLink`, `resolve.ts`), so a preview of an indexed twin can
  still differ from the click, as it already did for an image
  (`test/unit/links/opened-target.test.ts` records that the index's pick is
  not what Markdown navigation opens). Only the disk fallback and the click
  share one order here; the indexed case is a separate question for the
  owner.

Tests: `test/unit/editor/navigation-host.test.ts` runs one real directory
through both sides, `resolve` (fake `vscode` over the disk) and
`NoteResources` over the same files: two existing hidden twins, with
`create` true and false, giving the same file for the preview and the
click (failing before: the click opened the root's), the explicit `./` and
`/` forms, a root-only file with `newNoteFolder` set (no second note), and a
link that names no file (the preview says "Resource not found", the click
makes the note where it did, and the preview then finds it). Review nit,
added later: `resolve` for a bare link to another kind of file
(`[x](image.png)`, `create: false`) from a note in a subfolder opens a
vault-root file when none is beside the note (failing before: it did
nothing), the file beside the note when both exist, nothing for neither, and
`./` still never falls back to the vault root.
`note-resources.test.ts` adds the probe order of the disk fallback;
`test/unit/shared/link-location.test.ts` is rewritten for the two
functions (the open-image and rooted-link tests lose only the removed
argument; the image test keeps "the sibling first" and now expects the
vault root as its second place). Checks: Prettier, ESLint and the type
checks pass; the unit tests of navigation, resources, link location, the
open-image intent and rooted links pass (the new ones fail on the old
source); the full `pnpm check` is recorded with the #824 change that
follows. Not run: the browser, quality and VS Code suites.

Review finding (regression of the shared lookup order, fixed): the Quick
Switcher, with no note open, calls `navigation.resolve` with the vault root
as a folder URI for `source` (`file:///vault/`, no note). Looking beside the
source note used the source's parent, which for that URI is the folder above
the vault, and the containment check then refused the link
("Link escapes the vault"), so a note typed into the switcher could not be
made (`NewNote`, `area/NewNote`). Before the shared order a creating call
only looked at the vault root. `sourceFolderOf` (`host/navigation.ts`) now
takes a source URI that ends in `/` as its own folder, for the lookup, for a
`./` link and for the `newNoteFolder` of `.`; a note's folder is its parent
as before. A place two folders share (a note at the vault root, whose folder
is the vault) is asked about once. A path above the vault is still refused.
Tests (the first two fail before): `resolve` with `source = ${root}/` for a
bare and a foldered name and `./`, with `create` true and false, existing
and missing files, a `newNoteFolder` of a folder and of `.`, and `../` still
refused; the duplicate place asked once (the file system's `stat` is
counted); `test/unit/quickSwitcher/create-note.test.ts` types a name into the
real switcher with no note open, over the real navigation on a temporary
vault (`NewNote`, `area/NewNote`, and an existing name left as it was; fails
before). `test/support/disk-navigation.ts` now holds the `vscode` fake over
the real disk that `navigation-host.test.ts` carried twice, and
`memoryVaults` takes a root. Checks: `pnpm check`.

## A fragment-only link in a hidden note names that note (#824; 2026-11-21)

Review finding on #779's disk fallback, an index-only assumption it
exposed. After a hidden note `.raw/captured/page.md` is loaded by its rooted
path (`/.raw/captured/page.md`, which the disk fallback finds), a link in it
to its own heading, `[jump](#Part)`, failed: `load('#Part', source)` sent
the empty path to the index, whose file table lacks the hidden source
(`vault/resolve.ts` resolves an empty path only to a listed source, and
`exclusion.ts` keeps hidden entries out), and the disk fallback declines an
empty path (a folder is no resource). Result: "Resource not found".

- Rule: a link with no path, only a fragment, names the note it is in.
  `NoteResources.load` tries the index first (an indexed source answers as
  before), then `locateSource`, then the disk fallback. `locateSource`
  returns the source itself when the path is empty, for Markdown links
  (`#Part`, percent-encoded or not) and wikilinks (`[[#Part]]`, `[[#^id]]`)
  alike: the note is what the link names whatever the syntax, and no file
  is found by a name, so a wikilink still resolves a name only through the
  index.
- Containment is kept: `load` still requires the source to be a known
  one (`assertKnown`: a note this panel loaded, or the panel's own, inside
  the vault), `locateSource` returns nothing when the source no longer
  exists (so the link is "Resource not found" and remembered missing), and
  `containedStat` checks the file again by path and through symbolic links,
  so a note whose real path left the vault since it was loaded is refused.
- Not changed: a link that names the note (`page.md#Part`, `./page.md#Part`)
  resolves through the disk fallback as before; an indexed source resolves
  through the index.

Tests in `src/plugins/resources/note-resources.test.ts` (the first three
failing before): the two-step hidden load then `#Part`, for Markdown and
wikilink syntax and with an encoded heading or a block id; the source is
unknown until it was loaded; a fragment-only link to a note whose real path
now escapes the vault is refused, and to one that was removed is "Resource
not found"; controls for `page.md#Part` and `./page.md#Part` from the hidden
note and for `#Part` in an indexed note. The `resourcesOnDisk` fixture takes
an index of listed files and a set of escaping URIs.

Checks (this and the #823 change, on the branch): `pnpm check` passes. Not
run: the browser, quality and VS Code suites.

## Fence commands with carets on one line; editing commands refuse read-only (#810, #812; 2026-11-21)

Two issues from the post-merge review of #800 (#787's editing commands).

- **#810: one block per shared line.** #800 made Insert Code Block
  (`fenceLines`) and Insert Math Block (`mathBlockEdit`) edit every
  selection through `changeByRange`, each range grown to its whole lines on
  its own. Two carets on one line (`a|lpha be|ta`), or ranges whose first
  and last lines meet, each put fences around the same text: the line ended
  up outside two empty blocks. Both now go through
  `fenceSelectedLines` (`src/markdown/fence-lines.ts`, pure, shared because
  the two commands live in different plugins): the ranges' line spans are
  merged where they share a line, one block goes around each merged span,
  and every range keeps its place on the text and the main selection stays
  main. Carets on consecutive lines still get a block each, as #787 pinned
  ("line and insert commands act at every caret"); Obsidian's own result
  for carets on one line was not observed. Unit tests in
  obsidian-commands (two carets on a line, overlapping multi-line ranges, a
  range ending at the start of a caret's line, carets at both ends of a
  line, and controls: one caret, a shared line followed by a separate one)
  for both commands; each failed before the change.
- **#812: read-only.** CodeMirror's `readOnly` facet only advises commands;
  a dispatched change still applies. In VS Code the editor turns read-only
  when syncing fails for good (document/sync.ts), so such an edit would
  never reach the note. The formatting plugin's commands check it; the
  registered `editor:insert-mathblock` did not (before #800 too). Every
  command registered through `ctx.commands` in packages/markdown was
  checked:
  - Refused now (return false, no dispatch): Insert Math Block; Toggle
    Inline Math without the formatting plugin; Insert Wikilink (links);
    Insert Embed (embeds); Insert Callout (`insertCalloutCommand`); Toggle
    checkbox status and Cycle bullet/checkbox (`runChecklist`, so the Mod+L
    keymap's own check went); Insert Footnote (`insertFootnoteCommand`, no
    definition popover either); Insert Table and every `editor:table-*`
    command (refused before the active table's controller runs, so a
    read-only editor never starts #821's asynchronous sort); Add file
    property (and its Mod+; key), Add alias and Clear file properties
    (`PropertyEditing.add`, `addAlias` and `clear`; `add` and `addAlias`
    now return whether they ran, false only with no editor or a read-only
    one, so the commands and Mod+; report a refusal).
  - Already refused: formatting's inline toggles, highlight colours, line
    commands, Insert Link, Insert Horizontal Rule, Insert Code Block, Insert
    Tag, Clear Formatting, Swap Line Up/Down, Toggle Comment; Delete
    Paragraph (CodeMirror's `deleteLine` checks it).
  - Not editing commands: Add Cursor Above/Below (selection only); fold
    commands (folding, Toggle Fold Properties); Toggle Source; Follow Link
    and opening links; page preview; Look Up; the git change navigation
    and Show Change; Copy Link for Agent; `vim:consume-host-shortcut` and
    `vim:handle-ctrl-n` (replays a key to Vim); the host actions the
    commands plugin forwards (save, undo, redo, close, open as text, quick
    open), which act on the TextDocument in the extension host.
  - Not swept (no registered command): editing that a widget or key does
    itself, such as typing in a table cell, its clipboard and drags, the
    Properties sheet's inputs, image size keys, list continuation on Enter.
    `test/unit/features/read-only-commands.test.ts` runs the registered
    handlers in the unit fixture on a read-only state (refused, note
    unchanged) and a writable one (edits); the table commands with a stand-in
    active table whose `execute` is asynchronous like #821's (never started
    when read-only; a writable run resolves after it finishes); Insert Footnote
    and the three Properties commands through `insertFootnoteCommand` and
    `PropertyEditing`, whose popover and sheet need a DOM the fixture lacks
    (the registered Insert Footnote is also run read-only). Each read-only
    assertion failed with its guard removed; each has a writable control.

Checks: `pnpm check` passes. Not run here: `pnpm test:browser`,
`pnpm test:quality`, `pnpm test:vscode` (others run them on this machine).

Second review round (PR #814, 2026-11-22), each with a unit test that
failed before it (part of #826):

- **Table cells.** Formatting commands run on the active view, which with
  a table cell open is the cell's own `EditorView`; its state never had
  the note's `readOnly`, so Bold, Insert Link, Set Heading, Clear
  Formatting, Delete Paragraph and the rest edited the cell, and
  `CellProjection.projectChange` wrote the edit into the read-only note.
  The cell now carries the note's read-only state: set when it opens and
  changed through a compartment when the note turns read-only or writable
  (`noteReadOnly` and `followNoteReadOnly` in editor/api.ts; tables'
  `cell-read-only.ts` keeps the open cells and tells them from an update
  listener on the note's editor). The copy comes from the editor plugin
  because it owns the note's read-only state: the composition policy test
  forbids features from setting `EditorState.readOnly`. So those commands
  refuse and CodeMirror ignores typing in the cell.
  `CellProjection.open` opens no cell, `TableSelection.pointerDown` starts
  no selection, and `projectChange` writes nothing while the note is
  read-only. `TableGrid.replace`, through which table commands, the sort,
  the table clipboard (cut, paste, delete) and row/column moves by handle
  write, refuses too, and `TableController.write` checks again after a
  sort's keys have rendered, before it closes the open cell. Leaving a
  table at the note's edge (`TableKeyboard.leave`) adds no blank line.
  `src/plugins/tables/read-only.test.ts`, and in read-only-commands every
  formatting command (bar Add Cursor Above/Below) in a stand-in open cell
  of a read-only note.
- Coverage: Toggle Inline Math through `formatting.wrap` with the formatting
  plugin running (already refused), and the three Properties commands
  through their registered handlers (read-only; Clear file properties
  writable).

Of #826 this covers typing in a table cell and the table's clipboard and
drag (handle) writes. Left for #826: the Properties sheet's inputs, the
image size keys and list continuation on Enter.

Checks: `pnpm check` passes. CI's quality job failed once on this PR with
the known flaky large-vault byte check (#843); its Playwright quality specs
passed. Not run here: `pnpm test:browser`, `pnpm test:quality`,
`pnpm test:vscode`.

Third review round (PR #814, 2026-11-22), each with a unit test that
failed before it (`src/plugins/tables/read-only-cells.test.ts`):

- **Changes dispatched straight to an open cell.** The read-only facet only
  advises commands: Shift+Enter's `<br>` (`insertCellBreak`), the menu's
  Cut in a cell, Paste of one line into a cell and Clear formatting
  dispatched to the cell's view, which showed text the note never got. At
  the root, the nested editor's read-only extension (`noteReadOnly` in
  editor/api.ts) now also has a transaction filter that drops document
  changes while the note is read-only, whatever dispatches them;
  transactions that bring the cell's text to the note's (the note changed
  under it, or word motion moved it to another cell) are marked
  `nestedSync` and still apply. Up front, Shift+Enter adds nothing, Cut
  still copies but removes nothing, Paste reads no clipboard and writes
  nothing (also when the note turned read-only while the clipboard was
  read: no cell closes and the grid selection stays; that case got its
  test in the fourth round), Clear cells selects nothing, and formatting
  from the menu does not select the cell's text first.
- **No stale cell request.** Tab past the last row and the + strips below
  and right of the table ask for the new cell to open once the table is
  drawn again; when the write is refused the request is dropped
  (`TableToolbar.addRow`, `addColumn`).
- **Handle moves.** A row or column dragged by its handle remaps the
  column widths and moves the axis selection only when the move is written
  (`ColumnResize.remapFor` restores the widths otherwise; the operation
  comes from `moveOperation`).

Of #826 this round completes typing in a table cell (every edit path of
an open cell) and the table clipboard. Left for #826: the Properties
sheet's inputs, the image size keys and list continuation on Enter.

Fourth review round (PR #814, 2026-11-22), each with a unit test in
`read-only-cells.test.ts` that fails with the change undone:

- **Up and Down past a table in a read-only note.** The editor's
  ArrowUp/ArrowDown binding (`enterTable`) opened the table's first or last
  cell and took the key. Since the third round no cell opens in a
  read-only note, but the key was still taken, so the caret stuck above or
  below the table (a regression of this PR). `CellProjection.open` now
  returns whether a cell is open, and `TableKeyboard.enter`,
  `TableController.enter` and `enterTable` pass it on: the key falls
  through and the caret moves past the table as through text.
  `TableController.enterSourcePosition` and `TableKeyboard.arrow` pass it
  on too, and Tab past the last row reports whether the new row was
  written. `enterSelectedCell` already checked for an open cell; the
  pointer gestures do not run in a read-only note, and the menu's open
  only needs the cell closed (next item).
- **A cell left open when the note turned read-only.** Asking for another
  cell closes it (closing is not an edit), so the context menu of a
  right-clicked cell acts on that cell: Copy copies it, not the old cell's
  selection. The open cell itself stays open and focused.
- **Paste while the clipboard is read.** The guard for a note that turns
  read-only while Paste waits for the clipboard (`insertPasted`) is now
  tested: writable when Paste starts, read-only before the text arrives;
  one line leaves the open cell as it was, and cells close nothing and
  keep the grid selection.

Checks: my `pnpm check` runs for the third and fourth rounds, with a
private TMPDIR, passed. The PR gate's `pnpm check` on the third round's
head (d270e47b) failed one test, the PDF timing test "a dark page drawn
in slices is the page drawn at once", a known flaky test under load, and
passed everything else. Its `pnpm test:vscode` and CI passed. Not run
here: `pnpm test:browser`, `pnpm test:quality`, `pnpm test:vscode`.

Fifth review round (PR #814, 2026-11-22), each with a unit test in
`read-only-cells.test.ts` that fails with the change undone:

- **Arrows trapped in one cell.** Collapsing a grid selection opens its
  cell (`collapseSelection`, `extendSelection` through `openGridCell`),
  and the key was taken whether a cell opened or not; in a read-only note
  none opens and the one-cell grid selection stayed, so after Select all
  and Down every further arrow was swallowed. Where a key would open a
  cell and the note is read-only, `TableKeyboard.openOrSelect` selects that
  cell in the grid instead, with the focus on the grid; and in a
  read-only note an arrow moves a one-cell grid selection to the next
  cell (leaving the table at its edge) rather than collapsing onto it.
- **Focus lost from a cell left open.** Tab or an arrow at a cell's edge
  asked for the next cell; since the fourth round that closes the open
  cell in a read-only note, and destroying the focused cell editor left
  the focus on the page's body, where keys go nowhere. The same fallback
  selects the target cell in the grid and focuses the grid.
- The tables README lists `read-only-cells.test.ts`.

The keyboard and navigation tests' fake grids gain a writable note state
and their fake `open` returns true, as the real ones have and do.

Checks: my `pnpm check` (private TMPDIR) passed. The PR gate on the fourth
round's head (2b3599db) passed `pnpm check`, `pnpm test:vscode` and CI.
Not run here: `pnpm test:browser`, `pnpm test:quality`,
`pnpm test:vscode`.

Sixth review round (PR #814, 2026-11-22), with a unit test in
`read-only-cells.test.ts` that fails with the change undone:

- **Right-click outside the grid selection.** The context menu
  (`TableToolbar.showMenu`) opened a right-clicked cell outside the
  selection, which, when writable, also clears the grid selection. In a
  read-only note no cell opens, so the menu kept the old selection: Copy
  copied the old cells and the highlight stayed. Now `open` reports
  whether a cell opened, and in a read-only note the right-clicked cell is
  selected in the grid before the menu is built; inside the selection,
  the selection stays the menu's target.

Checks: my `pnpm check` (private TMPDIR) passed. The PR gate on the fifth
round's head (6c26d3c4) passed `pnpm check`, `pnpm test:vscode` and CI.
Not run here: `pnpm test:browser`, `pnpm test:quality`,
`pnpm test:vscode`.

Seventh review round (PR #814, 2026-11-22), with a unit test that fails
with the change undone:

- **Focus after a right-click.** The sixth round's menu fallback selected
  the right-clicked cell in the grid but did not focus the grid. With a
  cell left open from before the note turned read-only, asking for the
  clicked cell closed it, destroying the focused cell editor, and the
  focus fell to the page's body; the table's focus binding
  (`bindTableFocus`) could then clear the active table while the menu
  opened. The menu now takes its target through the keyboard's
  `openOrSelect` (made public; the controller wires it as the toolbar's
  `open`), so both paths select and focus alike and cannot drift; the
  toolbar's separate `select` is gone.
- The test builds the collaborators as `TableController` wires them, over
  a table without DOM: with a cell left open in a read-only note, a
  right-click on another cell leaves the focus on the grid as the menu
  opens and the table active, and Copy copies the clicked cell. The sixth
  round's test now runs on the same wiring.

Checks: my `pnpm check` (private TMPDIR) passed. The PR gate on the sixth
round's head (31c54c90) passed `pnpm check`, `pnpm test:vscode` and CI.
Not run here: `pnpm test:browser`, `pnpm test:quality`,
`pnpm test:vscode`.

## HTML embeds and the HTML viewer (#831; 2026-11-22)

**Superseded in part (2026-11-22, the same day): the HTML viewer described below was
removed; links to an HTML file open in VS Code's Integrated Browser. See the next
record.** The card, the `html` kind and the review fixes below stand.

Owner-approved 2026-11-21: a vault's `.html` / `.htm` file can be shown in a
note and opened from a link, without coupling to any generator. VS Code and
Cursor only; the hosts outside it are on `hosts-snapshot-2026-11-21` and are
untouched.

**First design, and why it was dropped.** The first version showed the file in a
frame in the note: `<iframe sandbox="allow-scripts">`, no `allow-same-origin`,
loaded by the file's `asWebviewUri` address, in a trusted workspace, with
`frame-src` naming the webview's source. A probe in a real VS Code 1.147 window
(the coordinator's, 2026-11-22; the first design was never run in a window)
found that the frame never loads: its document is `chrome-error://chromewebdata/`
and the box is blank. VS Code serves `vscode-resource` addresses only to its own
webview documents (through the webview's service worker), and an opaque-origin
sandboxed child frame is not one. The viewer's page framed the file the same
way, so it would have failed too. **Owner decision 2026-11-22: option B, the
viewer panel only, no live embed in the note.** The frame code, the sandbox
constant, the address check, the `frame-src` change and the change to the
editor page's message check were removed with it.

Design.

- `resources`: `Resource["kind"]` has `"html"` (`resourceKind`, `isHtmlPath` and `isHtmlLinkTarget` in
  `src/shared/html-file.ts`); the resource carries the file's address and no
  text, so a missing or escaping file fails as any embed's does. The resources
  api also exports the containment functions, so the viewer reuses the rule.
- `embeds`: an HTML embed is a **card** (`html-embed.ts`): the file's name, Open
  (link navigation: the viewer, or text in Restricted Mode, where the card
  says so) and Open as Text (`links.open` with `text`, `OpenOptions.asText`,
  skips the viewer). No frame, script or address is made, in any workspace.
  `html-embed-source.ts` reads the file from the three syntaxes (a wikilink
  embed, a Markdown image, a fenced `html-embed` block) and reads past any size;
  `html-embed-block.ts` turns a block that names a file into the embed
  placeholder in `render/postProcess`. A card reserves an attachment card's
  height (`estimated-height.ts`), so no budget moves. `embedsNote` is false for
  HTML, so editing the Markdown is the Edit button (`reveal: "button"`).
- `htmlViewer` (new plugin, host surface, `needs: ["panels"]`): the command
  `lumiere.markdown.htmlViewer.open` (hidden from the palette; declared in the
  manifest, `pnpm contributions`). A trusted workspace only. It reads the file in
  the host after containment and sets it as **the panel's own HTML document**
  (`document.ts`), not in a child frame: a `<meta>` policy and a `<base href>`
  (the webview address of the file's folder) are put first in its `<head>`.
  One panel per file; opening it again shows the tab and loads the file again
  (the page text carries the load time). `localResourceRoots` is the vault.
- `views.panel` gained `PanelOptions` (key, column, resource roots, retain
  context) and `webview.resource(uri)`; every panel has `enableCommandUris:
false`. The graph's panel is unchanged. `host/navigation.ts` hands an HTML link
  to the command when it is registered, else opens it as text; that routing lives
  in `host/html-viewer-route.ts`, since #848 left `navigation.ts` at the 400-line
  limit.
- `post-process.ts` reached the 400-line limit, so what an embed that cannot be
  shown says (`showError`, `clearError`) moved, with no change of behaviour, to
  `embed-errors.ts`.

The policy the viewer sets, exactly (`S` is the webview's `cspSource`):

```text
default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' S https:; style-src 'unsafe-inline' S https:; img-src S data: blob: https:; font-src S data: https:; media-src S data: blob: https:; connect-src S blob: https:; frame-src https:; worker-src S blob:; base-uri S; form-action 'none'
```

The page is the document, so its own inline and vault scripts and styles must run
(`'unsafe-inline'`, `S`). `https:` scripts and styles are allowed because pages
often load a library from a CDN, which a trusted workspace allows (stated in
`plugins/htmlViewer/README.md`). `'unsafe-eval'` is there because many
generated pages need it and a page that can run its own script gains nothing
from it (a decision the owner may reverse). The rest is closed unless named.

Security, and where each rule is enforced and tested.

1. **Isolation.** The page is a separate webview with its own origin, so it
   cannot reach Lumiere's editor. It has `acquireVsCodeApi`, so **no
   `onDidReceiveMessage` handler is registered for the panel** and nothing is
   posted to it (`htmlViewer/host.ts` never calls `webview.onMessage` or `post`;
   `test/unit/htmlViewer/host.test.ts` uses a panel that throws on either;
   `test/unit/host/panel-adapter.test.ts` shows creating a panel registers
   none). `enableCommandUris` is false (`host/panel-adapter.ts`, tested).
2. **Resources.** `localResourceRoots` is the vault alone (`resourceRoots` of
   `PanelOptions`; `host.test.ts`, `panel-adapter.test.ts`); `enableScripts` is
   true.
3. **Trusted workspaces only.** The command opens the file as text in Restricted
   Mode and reads nothing (`host.test.ts`). The card in a note never runs a page
   (`html-embed.test.ts`: no frame, script, object or address, trusted, untrusted
   and unknown).
4. **Containment.** The file is checked by path, through symbolic links
   (`containedResource`, the embeds' rule) and against the workspace folders
   before it is read; a refused file is never read (`host.test.ts`: outside, a
   sibling prefix, `..`, another scheme, a vault outside the workspace, a symbolic
   link, a real path). `host/navigation.ts` still runs `contained` first
   (`editor/navigation-host.test.ts`). The file is at most 16 MB.
5. **The document.** The policy is tested to the character, and the injection
   (with and without a head, a comment, a byte order mark, a base or policy of
   the file's own, a `<head` inside a script) in `htmlViewer/document.test.ts`;
   the injected text has no script.
6. **Not changed.** The editor page's CSP (`frame-src https:`), DOMPurify
   (`sanitizer-options.ts`, `security.ts`) and the editor page's `fromHost`
   message check are as on main.

Review fixes (2026-11-22, after the gate). (1) The viewer command ran its
Restricted Mode branch before any containment check and without the column, so
the public command opened any URI as text and Open Link to Side opened in the
active group. It now runs the pure checks (the vault in a workspace folder, or a
`file:` vault when there is none; the file in the vault by path) before the trust
branch, refuses in both modes, and passes `{ viewColumn }` to `vscode.open`. A
virtual workspace's folder still counts as a workspace folder, so its files open
as text as they did. A link opened by navigation did not get main's options in
Restricted Mode (a Cmd-clicked link opened a preview tab, and `preserveFocus` was
lost), because the command is given only a column. `host/navigation.ts` now opens
the file as text itself when the workspace is not trusted, after `contained`, with
the options main gave (`preview: false` for a kept tab, `preserveFocus`, the
column); the command's own Restricted Mode branch is for direct callers, and keeps
the column. (2) `htmlEmbedTarget` and
`parseHtmlEmbedBlock` took addresses: a vault target only now (`resources`'
rule), so `![alt](https://host/page.html)` is no card and an `html-embed` block
naming an address or `C:/…` stays code. (3) `embedsNote` is false for an
`html-embed` block, so `EmbedBlock` watches no height and keeps none.

Review fixes, second round (2026-11-22). (4) The viewer's tabs were not tied to the
plugin's lifecycle: turning `lumiere.markdown.plugins.htmlViewer.enabled` off left
them open and running scripts, and a read that finished after the stop still made a
panel. The plugin now keeps the tabs it opened (one per file; asking again gives the
same panel, which the adapter keeps), closes them in a `ctx.effect` cleanup (as
`graph/session.ts` and `gitDiffEditor/host.ts` do), forgets one the reader closes, and
makes no panel when `ctx.isLive` is false after the read. (5) `isHtmlFile` stripped
`?` and `#`, right for a link's text and wrong for a decoded file path, where they are
part of the name: `C# notes.html` was not HTML, so it was a generic card and opened as
text. Two checks now (`src/shared/html-file.ts`): `isHtmlPath` for a vault path or a
decoded URI path (`resourceKind`, the viewer's request, navigation), by extension
alone; and `isHtmlLinkTarget` for a link's text, read as `resources` reads it (a
wikilink ends at its first `#`; a Markdown destination ends at its first literal `#`
and is then percent-decoded, so `%23` stays in the name; `?` is part of the name).

Left for a separate change. `fromHost` (`webview/transport.ts`) accepts a message
with no `source`, and a frame removed right after it posted reaches the page that
way. The first design added a frame, which made this reachable; it also exists
today for a raw `<iframe src="https://…">` in a note in a trusted workspace (a
remote page that posts, then is removed by a redraw). Fixing it (refusing an
opaque origin and the window of an `iframe` in the page) was in the first
version of this change with a test; it is not part of an HTML viewer and was
dropped to keep this one focused. Done since (#850, 2026-11-24): `fromHost` takes
a message only when its origin is the page's own (not `"null"`) and its source is
a window that is not one of the page's `iframe`s, so a message with no source is
refused (`test/unit/ported/host-event.test.ts`).

Community plugin compatibility (owner request 2026-11-21). Read, not run:
https://community.obsidian.md/plugins/embed-html (Embed HTML) and its demo notes
"00 Start", "02 Custom Size" and "03 Scroll to Element" in
https://github.com/mnaoumov/obsidian-embed-html;
https://community.obsidian.md/plugins/html-embed (HTML Embed),
https://community.obsidian.md/plugins/local-html-embed (Local HTML Embed) and
https://community.obsidian.md/plugins/html-widget-embed (HTML Widget Embed).
Their syntax is read so notes written for them show the card; those plugins
embed the page live, and Lumiere does not (docs/PARITY.md, "Community plugin
compatibility", one row per difference). The demo note "04 Extract Element" and
the repository's settings note were not read. No plugin code was read or copied.

Tests (unit only; no browser spec added). `shared/html-file`,
`embeds/html-embed` (with `html-fake-dom.ts`) and `html-embed-source`,
`htmlViewer/{document,request,host}`, `host/panel-adapter`, additions to
`resources/note-resources`, `links/host` and `editor/navigation-host`, and the
viewer registered in the contribution-parity test.

Checks: `pnpm check` passes (unit tests: core 97, agents 50, markdown 3,864, pdf 938
passed and 1 skipped; run with a private `TMPDIR`, as the shared tsx cache made it
take hours). `pnpm --filter @workshop/markdown test:quality` passed once (the 9
Playwright checks and the large-vault test), no budget touched. Browser specs run,
only those the change touches: pdf-embed, image-remount-height,
inline-image-remount-height, note-embed-remount-height, embed-under-tall-props,
link-clicks, build, first-paint-snapshot, iframe-remount-height,
html-css-height-remount and html-media-remount-height (32 passed). Not run: the
full browser suite and `test:vscode` (the owner probes the viewer in a real window).

Not verified, for the owner's probe in a real window: that VS Code runs the
panel's page (its inline script) and applies the `<base>` and the policy; that a
relative stylesheet, script and image load from the vault; that an `https:`
library loads; that a `fetch` of a vault file works across the webview's origins;
that the hidden tab keeps its page (`retainContextWhenHidden`); and what a link
inside the page does.

## HTML links open in VS Code's Integrated Browser; Lumiere's HTML viewer is removed (#831; 2026-11-22)

Owner decision, 2026-11-22: reuse VS Code's own Integrated Browser instead of
Lumiere's `htmlViewer` panel (added in #845). Checked in the installed VS Code
1.147 (`workbench.desktop.main.js`): `workbench.action.browser.openFile` ("Open in
Integrated Browser") takes a file URI (else the active editor's) for `.html`,
`.htm` and `.mht(ml)` files (a `file:` URI, or a remote one with a setting) and
opens it in the Integrated Browser, an Electron browser view that reloads a
`file:` page as it changes; `workbench.action.browser.open` takes a URL string or
`{ url, openToSide }`. Cursor and older VS Code builds may not have either. This is
less to keep: no panel, no policy (a `<meta>` CSP with `'unsafe-eval'`), no page
text read in the host, no message-handler rule to uphold, no lifecycle of tabs.

What changed.

- `host/navigation.ts` hands an `.html` link to `host/integrated-browser-route.ts`
  after the same `contained` check every link gets. In a trusted workspace, if the
  window has `workbench.action.browser.openFile`, it runs that command with the
  file's `Uri`. **Open to the Side** (`place: "side"`) runs
  `workbench.action.browser.open` with `{ url: uri.toString(), openToSide: true }`
  when that command exists, and the file's own command when it does not or when it
  rejects. A browser that rejects the file (a remote file, a build that refuses it)
  or a window without the command opens the file as text, as main did, with the
  options the link was opened with (a kept tab for Mod-click, `preserveFocus`, the
  group). Restricted Mode is unchanged: text, and the browser's commands are never
  looked for. `links.open`'s `text` and `OpenOptions.asText` stay, for the card's
  Open as Text, and skip the browser.
- **Availability** is detected by asking VS Code for its commands
  (`vscode.commands.getCommands(true)`) and looking for the two ids, in the host
  adapter (plugins never import `vscode`; the card's Open reaches it through the
  `links.open` RPC). A window that has the command keeps it for good (one
  `getCommands` call per window); one that does not is asked again after 30 seconds,
  since the workbench registers its commands as it starts. Other files never ask.
- **Removed**: the `htmlViewer` plugin (command `lumiere.markdown.htmlViewer.open`,
  setting `lumiere.markdown.plugins.htmlViewer.enabled`, both gone from
  `package.json` by `pnpm contributions`), its page and policy builder, request
  checks, tab lifecycle and tests; `PanelOptions` and `webview.resource` (only it
  used them; `host/panel-adapter.ts` and the panel fakes are as before #845); the
  containment re-export in `resources/api.ts`. **Kept**: the card with its Open and
  Open as Text, the `html` resource kind, `isHtmlPath` and `isHtmlLinkTarget`, the
  `html-embed` block, and `links.open`'s `text`.
- The two records above are history and are left as they were; their viewer
  sections no longer describe the code.

Tests (unit only). `editor/navigation-host.test.ts`: `openFile` with the file's URI
(`.html`, `.htm`, names with `#` and `?`, a subpath ignored), as text when asked,
the side open by address and its two fallbacks, a window without the commands (every
place and `preserveFocus` option text, as main), a window with only the address
command, a browser that refuses the file, the commands asked for once and again after
30 seconds when absent, other files never asking, Restricted Mode's options and no
lookup, and a file outside the vault refused first. `embeds/html-embed.test.ts`: the
card's Open and Open as Text wiring (unchanged).

Checks: `pnpm check` passes (core 97, agents 50, scroll 13, markdown 3,887, pdf 953
passed and 1 skipped; a private `TMPDIR`). Browser specs run, only those the change
can touch (48 passed): pdf-embed, image-remount-height, inline-image-remount-height,
note-embed-remount-height, embed-under-tall-props, link-clicks, build,
first-paint-snapshot, iframe-remount-height, html-css-height-remount,
html-media-remount-height, the online-videos and tweet specs, selection-inline. Not
run: `test:vscode` and the full browser suite (the owner probes the Integrated
Browser in a real window).

Not verified, for the owner's probe in a real window: that `workbench.action.browser.
openFile` opens the page and reloads it on save; that `workbench.action.browser.open`
with a `file:` address opens it beside (if it does not, the file's own command
opens it in the active group); what Cursor does.

## A jump paints its heading at its final place in the first frame (#859; owner report, 2026-11-22)

Report: "when I click the section in outline of markdown and go to that
section, the markdown editor flickers". Measured in VS Code 1.147 with a note
of `# Long note` and six `## Topic n` sections (a paragraph, a callout, a
list, a code block, a table): per animation frame inside the webview, the first
frame after a click on "Topic 4" had `scrollTop` 2933 with the heading's text 4.8
px below the scroller's top, under the sticky bar (25 px, now pinning "Long
note"); the next frame had 2913 and the text 24.8 px down, where it stays. A
jolt of the whole note by 20 px on every jump.

Cause. `links/scroll-to-top.ts` scrolled the target to the top with CodeMirror's
default margin (5 px) and looked for the sticky bar only two animation frames
later (`defaultSchedule`, a `requestAnimationFrame` inside one), then moved the
held target below it (`ScrollHold.move`), which CodeMirror applied in the frame
after that. The bar itself is drawn in the jump's own frame (the sticky plugin's
measure, then its microtask redraw after the scroll), so the frames in between
were painted with the heading under the bar: one in VS Code, three in the
browser harness.

Two more findings, both of which a first attempt tripped over:

- A bar of several rows is not found in one step by looking at the page. With
  the heading 5 px from the top, the bar for "Sub 5.1.1" showed three rows (its
  own too: 73 px); moving the heading below that made it two rows (49 px), a
  second correction. Correcting after the fact, even in the same frame, left
  a frame at 73 px in the browser spec.
- CodeMirror's `defaultLineHeight`, which is the sticky rows' height, is
  re-measured from the first short, plain line it has drawn. In the VS Code
  note it was 21 px at the top of the note (a code block's lines) and 24 px
  once the jump drew other lines, so the bar a jump finds is 25 px where the
  page said 22 before it. Predicting the bar alone left 3 px, in a frame of its
  own.

Fix, in two parts that need each other.

1. The first scroll leaves room for the bar the target will have. The sticky
   plugin answers `heightAt(position)`: the ancestors it would pin with that
   line first below it (the same `stickyHeadings`, the same row limit), times
   the row height, plus the bar's own border, which the page measures with it.
   It reaches the jump through a new editor facet, `pinnedChromeHeight`
   (`editor/api.ts`), not an import of the sticky plugin: any chrome pinned over
   the note can contribute, and with no sticky plugin the height is 0 and the
   jump is as before. `navigate.ts` passes it to `scrollTargetToTop`
   (`pinnedHeight`), which uses it as the margin of the scroll and the hold, and
   as the height the correction assumes. The height of the bar on screen is still
   never used (it belongs to the place the jump leaves; the clamp bug the old
   comment names).
2. What that leaves is corrected before the frame is painted. The first look
   for the bar is the frame the jump scrolls in (`nextFrame`: a
   `requestAnimationFrame` asked for right after CodeMirror's own, so it runs
   after CodeMirror's measuring and the bar's redraw), not two frames on; the
   ones after it are as before. And `ScrollHold.move` measures at once
   (`measureNow`, the reading trick `measureOnResize` already uses), where it
   used to leave the scroll to CodeMirror's next frame.

Alternatives. Correcting in the same frame without predicting (the first
attempt) fails the multi-row case above. Predicting without correcting leaves
the 3 px. Using the bar on screen as the first margin is the clamp bug. A
scroll margin contributed by the sticky plugin is the design the sticky README
rules out (a bar that resizes would retarget the scroll mid-read).

Not changed. A click on a pinned heading in the sticky bar scrolls on its own
(`stickyScroll/webview.ts`, `editor.navigate` with the bar's current height as
the margin), not through the links plugin's `navigate`; it is as before.

Tests. Unit (fail before, pass after): `scroll-to-top.test.ts` (the first scroll's
margin and hold are the predicted height and nothing is corrected when the bar is
as predicted; a bar that is not is still corrected; no bar, CodeMirror's margin;
the first look is one frame and later ones two; a bar drawn in the jump's frame is
corrected in it), `view-state.test.ts` (moving a hold measures at once),
`stickyScroll/view.test.ts` (`heightAt`: parents only, the row limit, the border),
`editor/pinned-chrome.test.ts` (the tallest contribution). Owner-requested
browser and native specs, which sample every frame where it is about to be
painted (a resize observer, which runs after the frame's animation callbacks and
before paint; a sampler of animation callbacks of its own can run between
CodeMirror's and the correction and see a state that is never painted):
`test/browser/outline-jump-jolt.spec.ts` (six jumps in a note with parents, a
code block, a chapter with no parent, the first section and the end of the note;
every painted frame within 2 px of where the heading settles and never under the
bar) and `test/vscode/outline-jump-jolt.spec.ts` (five Outline clicks in a real
window, the last to a heading with two parents; the same two checks). The old
`outline-jump-flash.spec.ts` stays as it was: its 40 px tolerance is right for a
note an image above the heading moves on its own, which it measures.

Before and after, real VS Code 1.147, first painted frames of the click on
"Topic 4": before `[scrollTop 2933, heading text 4.76, bar bottom 25]`, then
`[2913, 24.76, 25]`; after `[2913, 24.76, 25]` from the first frame on, and the
same for Topic 1 (737.5), Topic 5 (3870.5), Topic 0 (46) and Sub 3 (3040, text
49.75, bar 49 for two rows).

Review finding (Gemini on #859, checked and confirmed). Near the start of a
note the target's parent can still be on screen when the target is at the top:
`# Title` and `## Early` with no blank line (Source mode: lines 0 to 24 and 24
to 48; Live Preview: the parent's line is 31 px and the text of the section
starts 47 px down), or with a blank line in Source mode. The sticky bar does not
pin a parent that is on screen, so the prediction (25 px, from the ancestors)
and the bar the page shows (0) disagreed; the correction took the room back
(margin 0), which scrolled the parent away and brought the bar over the section,
and the next look put the room back, three times, ending with the section under
the bar. Reproduced before the fix in both the browser harness (Live Preview
adjacent headings; Source with a blank line) and real VS Code (Live Preview,
adjacent): the first frames `[scrollTop 47, heading text 0.06, bar bottom 25]`,
then `[22, 25.06, 0]`, then `[47, 0.06, 25]` again, settled under the bar.

Fix, in `links/scroll-to-top.ts`: the line is never moved above the room the
jump reserved (`initialHeight`), so a bar shorter than the prediction (the parent
on screen) takes nothing back, and a correction that would only restore the
margin before the last one (the bar flips between two heights as the line moves)
ends the looking, keeping the taller margin (`MarginCorrection`). Why not the
other options: predicting the bar from the landing scroll position needs the
layout of lines that are not drawn yet, so it would be wrong by a heading's
padding near the borders it exists for; accepting the prediction only at the
start-of-note clamp misses Live Preview's headings, whose scroll does not clamp.
The cost: a bar that turns out shorter than predicted leaves the line a little
lower than flush (here 25 px from the top, with the parent's tail above, no bar),
never under a bar. The sticky plugin and the start-of-note clamp rule for a
heading without a parent (`outline-jump-top.spec.ts`) are unchanged.

Tests for it. Unit, fail before: `scroll-to-top.test.ts` (a shorter bar leaves
the line; never below the reserved room; a correction back to the last margin
ends the looking and keeps the taller one; the same through `scrollTargetToTop`).
Browser, fail before in two of four: `outline-jump-jolt.spec.ts` jumps to a
section right under, and a blank line under, the note's first heading, in Live
Preview and in Source mode, every painted frame within 2 px of where it settles
and never under the bar. Real VS Code, fails before:
`test/vscode/outline-jump-jolt.spec.ts` second test (adjacent headings). After,
the first frame is the settled one: Live Preview adjacent `[22, 25.06, bar 0]`,
a blank line under `[46, 25.06, 25]`; Source adjacent `[0, 27, 0]`, a blank
line under `[23, 28, 0]`.

Checks (a private `TMPDIR`; suites one after another), after the review
finding's fix: `pnpm check` passes (core 97, agents 50, scroll 13, markdown
3,901, pdf 958 passed and 1 skipped). `pnpm test:browser`, Markdown half: 490
passed, with the new specs (the PDF half is not touched, not run).
`pnpm test:quality` was run before the finding's fix (9 passed, and the
large-vault test passed) and not again: the fix changes only the correction made
after a jump. Real VS Code 1.147 on the built-in display, one spec at a time
under the shared lock: `outline-jump-jolt` (both tests), `outline-jump-flash`
and `outline-jump-top`, 4 passed; `outline-jump-jolt` failed first (a frame at
2933 against 2913, then, with the second part missing, at 2916; and for the
finding, a frame at 47 under the bar). The whole `pnpm test:vscode` was not
run.

## README and ARCHITECTURE rewritten (owner request, 2026-11-22)

The owner asked for the README and docs/ARCHITECTURE.md to say what Lumiere
is: an Obsidian-style Live Preview Markdown editor, plus a fast PDF reader,
inside VS Code and Cursor, whose aim is to keep the good properties of
Obsidian. Both are rewritten against `main` at 0.1.22, with each claim checked
against the code, the plugin READMEs, `package.json` contributions and
CAPABILITIES and PARITY.

README: the positioning and a short "why", then the features grouped (Writing,
Linking and navigation, Embeds, Your vault as it is, PDF, Agents), a link to
the sample vault's Codespace, install, settings, "Differences from Obsidian"
and links to the deeper documents. It embeds no screenshot: the images in
`docs/screenshots` and `docs/pr-screenshots` show the product under earlier
names ("Markdown Workshop", "Lumière") and test fixtures, so they no longer
match.

ARCHITECTURE: rewritten as a one-read description of the system (extension host
and webviews, layering, the plugin core and a plugin's anatomy, the plugin
trees, host services, the document, the pipeline from dialect to Live Preview,
the vault index, navigation and reveal, the PDF reader, agents, security, the
opening path, the test layers and the merge gate). It drops the old
assessment tables and the measured opening times, which the code and the
quality budgets now carry, and keeps six verified rough edges.

Claims removed or corrected from the old text: the README no longer says a PDF
Copy link carries a snapshot of a drawn region (it never puts an image on the
clipboard; the region tool is off by default, and a snapshot goes only to the
opt-in MCP tool and the IDE context). Its agents section no longer says the
selection opens in the editor's own chat as a rule: for notes, `auto` opens a
chat only when it is the only agent installed (or the `target` setting forces
one), and a PDF's Copy link only copies. It says Backlinks and Outgoing Links
are off by default, and "Lumiere was briefly called Lumiere" now reads "Lumia"
(its name before #673). ARCHITECTURE no longer says
EmbedPDF is 3.0.0 (it is 3.2.0), no longer lists five critical panel hosts
(there are seven), and no longer says 17 window features wait for the first
editor (it is 15).

No code changed. `pnpm check` passes. The Markdown documents are not part of
`pnpm check`: Prettier ignores `*.md`, and no test reads them.

## A note opens without moving (owner report, 2026-11-27)

Report: "the properties and other component introduction animation is ugly".
Measured in the real webview, 4x CPU throttle, a screencast per opening, on two
notes of the owner's vault (a note with a 13-row Properties sheet, callouts and
tables; a note with 20 rows). What the eye saw:

1. Snapshot path (the common one in VS Code). 274 of 307 notes of the vault have
   frontmatter the old snapshot could not size (a YAML line over 80 characters, a
   nested value, more than 5 list items). It drew a bold "Properties" label and
   then nothing, for 0.6 to 1.2 s, and `snapshot.remove()` cut to the finished
   editor in one frame.
2. No-snapshot path (a restored view, a search match, Source mode, readable line
   length). The lone label over a blank reserve; a black bar the height of the
   reserve at the left (the caret at position 0 beside the block widget:
   `coordsAtPos` of a block widget is the whole widget); no gutters; raw
   `> [!warning]` and pipe text. Then in one frame the sheet, the gutters (all
   the text moves 69 px right: line numbers at `mw:properties`, change bars and
   fold markers a phase later) and the callouts and tables, with every block
   below reflowing.

Design, in the order the problems were fixed:

- The Properties skeleton (`markdown/properties/frontmatter-skeleton.ts`): the
  sheet's own rows, muted, from a line scan of the YAML (no parse, so the YAML
  runtime stays out of the first paint), in the sheet's own classes and DOM
  shape. The host cannot know the pane's width, so no pixel estimate can be
  exact for wrapping text or chips; drawing the rows with the real box model
  makes the browser the estimator. Only a value the scan reads exactly is drawn
  that way (scalars as YAML 1.2's core schema reads them, quoted strings
  without escapes, flow and block lists of scalars up to 50 items, single
  wikilinks); anything else is one line of source and the sheet is not exact.
  The snapshot continues below an exact skeleton (`isEstimable` is gone). A
  throwaway probe compared every row's top and height against the real sheet at
  520, 760 and 1100 px on both notes and a synthetic note with every value kind:
  equal to the pixel (the first draft was 4.5 px short on list rows: an
  editable `multi-select-input` is a line tall even when empty).
- The real sheet starts from the height its skeleton measured
  (`markdown/properties/sheet-height-memory.ts`). CodeMirror lays the gutter out
  from the widget's estimate until it measures it, and the estimate was 2 px
  short, so the line numbers below the sheet moved for a frame or two when the
  sheet mounted. That, with the caret blink and the fold marker's 120 ms
  opacity transition, was the "gutter flicker"; the first is fixed, the others
  are not flicker.
- Crossfade (`webview/snapshot.ts`): the snapshot fades out over the editor for
  100 ms, starting when the features have loaded: two frames earlier than the
  removal it replaces (the double `requestAnimationFrame` is gone), so the
  element now outlives that removal by up to about 100 ms, as a fading,
  `pointer-events: none` cover over an editor that is complete and takes input
  at once. Nothing waits for it. A `transitionend` listener plus a timer remove
  it; with reduced motion it goes at once.
- `is-opening` (`webview/opening.ts`): set on the page's parent when the editor
  mounts without a covering snapshot, cleared 100 ms after the features have
  loaded (3 s at the latest). `webview/styles/opening.css` animates only under
  it, so widgets that CodeMirror mounts again on a scroll never animate;
  everything is opacity, from partly visible (0.4, or the skeleton's 0.55 for
  the sheet) so nothing that was readable fades in; nothing animates with
  `prefers-reduced-motion`. Nothing waits on it.
- Gutters: until each of the line numbers, change bars and fold markers mounts,
  an empty strip of its width (CSS `order` after the gutters mounted so far)
  keeps the text in its place. Measured at every state, for all eight
  combinations of the three features, the first line of text is at the same x
  from the first frame to the last (69.1 px with all three). The `:last-child`
  rules that give VS Code's 26 px gap are suspended for a gutter that is last
  only for now.
- The caret is not drawn inside a block widget, focused or not
  (`caret-geometry.ts`): before, only a blurred editor skipped it. A focused
  outer caret in a block widget is always the placeholder before Properties'
  caret guard moves it, or a table whose cell editor draws its own.
- Pending blocks (`livePreview/pending-blocks.ts`): while a callout, table,
  display math, Mermaid fence or embed's feature is on but has not registered,
  the block is an empty `DeferredBlockWidget` of its estimated height instead
  of raw Markdown. `shared/first-view.ts` lists, for each first-view feature,
  the block it draws or says it draws none (a unit test fails for a feature in
  neither). The shells are in one compartment: a feature's renderer replaces
  its shell, and `editor/featuresLoaded` drops the rest, so a feature that
  failed shows its source, never a permanent blank. The frontmatter placeholder
  joined them: with Properties off, hidden or shown as source it used to stay
  in place of the frontmatter for good.

Limits. Inline decorations that change a line's text (links, tags, footnote
marks, task boxes, inline math and images) still come in place without a
reveal; the text of the line reflows when a wikilink's brackets go. Images and
diagrams that load later do not fade in on their own load; they are revealed
with their block. (A note whose Properties are stored collapsed was first drawn expanded,
which with the snapshot continuing below an exact sheet would have been a new
jump for every such note. The host now reads the flag from the workspace's
storage, as the Properties host does (`shared/properties-collapse.ts` holds the
key and the read): the snapshot draws the heading alone and the text below it,
the snapshot's layout key carries the flag, the `ready` answer repeats it
(`propertiesCollapsed`, optional, so older answers read as expanded) and the
no-snapshot placeholder draws the same. If the state changes between the page
and the answer the key differs and the snapshot is dropped at once. A probe of
the three cases, with the real editor beneath: collapsed on both sides, the
snapshot's lines are where the editor puts them to 0.5 px; expanded on both
sides, likewise; collapsed then expanded, the snapshot is dropped. The no-snapshot
first frame is the heading alone at the collapsed sheet's measured 61 px.) The
reserve assumes a left-to-right page. The skeleton draws no row icons (a
16 px box), so they appear with the sheet.

Tests. `test/unit/properties/frontmatter-skeleton.test.ts` (the scan, the markup,
the chrome equal to the sheet's, no YAML in the import graph),
`sheet-height-memory.test.ts`, `test/unit/webview/opening.test.ts` (the lifecycle,
the crossfade, the reserve classes, the CSS rules that keep animation under
`.is-opening`), `src/plugins/livePreview/pending-blocks.test.ts` and
`test/unit/livePreview/pending-blocks-match.test.ts`, and the snapshot tests.
`first-paint-snapshot.spec.ts` now holds the frontmatter note to the same
0.5 px as every other (it had a 2 px allowance).

Opening speed. The owner's constraint was that no animation, skeleton or
reserve may add time before the editor is usable. The marks (`mw:ready`,
`mw:first-paint`, `mw:properties`, `mw:features`) were measured at 4x CPU
throttle in the real webview, on the two notes above and on a 100-property
note, the old build and the new one alternating run by run (12 to 16 pairs per
configuration; the machine's drift between runs is larger than the effect, so
unpaired medians are not comparable). The paired medians of the new build minus
the old, in ms, were between -6 and +12 for every mark of every configuration,
the new build slower in about half the pairs. The entry (`editor.js`,
minified) is 702,317 bytes before and 711,399 after (gzip 227,603 and 230,996),
`editor.css` 77,443 and 80,054 (gzip 15,233 and 15,724).

The first measurement was not as good: the no-snapshot opening of the first note
was 14 to 32 ms slower per mark in 12 of 16 pairs. A trace (`devtools.timeline`)
put it in `UpdateLayoutTree`, 114 ms against 164 ms, and removing the
gutter-reserve CSS block brought it back. The cause was not a rule but the
reserve's widths being custom properties set on `.cm-scroller`: custom
properties inherit, so changing one as each gutter mounted restyled every
element of the note. They are now properties of the strip's own `::before`
(nothing inherits them) and the `:has()` tests look at children only;
`test/unit/webview/opening.test.ts` pins both. With that, `UpdateLayoutTree` is
123 ms against 128, and the paired marks are as above. (Without the reveal
animations it had been 150 ms against 164, so they were a quarter of it and the
gutter block the rest.)

Exactness, measured. Over the 309 notes of the owner's vault that have
frontmatter, the scan reads 296 exactly (the old size rule covered 33 of 307);
for every one of them a differential check against `renderProperties` found the
same rows, controls, shown values and chips (`test/unit/properties/skeleton-parity.ts`,
which also runs in the unit suite over an awkward-YAML table and the
repository's own fixtures and documents). A review of the scan found
two mistakes the vault does not contain, both fixed and pinned by that table: a
value that starts with a bracket is a flow list in YAML (`- [[Note]]`,
`[unclosed`), and only a comment may follow a quoted value (`"x" y`,
`'a' 'b'`). The 13 it does not read are `authors:` lists of more
than 50 names.

## Issue #1001 — Keep closes the text-editor leave-behind

Keep now awaits the existing `activeEditor.closeSiblingTabs(uri, "lumiere")`
service after `vscode.openWith` succeeds, before its success notification.
This matches Toggle Text Editor without changing the shared helper: only clean
text siblings for the same URI in the active group are eligible; dirty tabs
and unrelated views remain protected. No extension version or Marp filename
recognition changes. Generic `deck.md` fixtures only; #993 is out of scope.

Verification: the updated Marp tests first failed on the base (15 passed,
3 failed for missing sibling close). The focused command
`pnpm exec tsx --test packages/markdown/test/unit/marp/*.test.ts packages/markdown/test/unit/editor/toggle-text-editor.test.ts`
then passed all 26 tests, including delayed and failed `openWith` cases.
`pnpm --filter @workshop/markdown typecheck` passed all eight projects,
including plugins/tsconfig.host.json and test. Changed-file ESLint and
Prettier checks passed. The attempted additional
`toggle-sibling-tabs.test.ts` run could not load the `vscode` module under plain
tsx (26 other tests passed, one file failed to load); the helper is unchanged.
Full root `pnpm check`, browser/quality suites and native/Host GUI tests were
not run. Official VS Code installed-build testing is reserved for a separate
pass; source/unit checks do not establish the visual after-state.

## PR #1006 R1 — hidden diagram chrome is not hit-testable (2026-12-01)

The external-text-selection hide rule now disables pointer events on Inspect,
Copy and Edit as well as hiding them. This prevents the visible Mermaid language
label from exposing an invisible Edit hit target. The rule remains scoped to
`mw-external-text-selection`; normal diagram controls and native node-label
selection are unchanged.

The CSS unit assertion captures the complete hide rule and requires both
`opacity: 0` and `pointer-events: none`. Against the unchanged pre-fix CSS it
failed on the missing pointer-events declaration (exit 1); after the fix the
18 diagram/chrome tests passed (exit 0). Host GUI verification and new-head
screenshots are deferred to the orchestrator; no installed-app claim is made.

Verification: `pnpm --filter @workshop/markdown test` passed (4,204 tests,
exit 0), Markdown typecheck passed (exit 0), and `pnpm check` passed (exit 0).
`pnpm test:browser` failed (exit 1): Markdown had 495 passes and two failures
in `editing.spec.ts` (Mermaid margin double-click reveals source) and
`image-selection-chrome.spec.ts` (Inspect button missing after double-click).
These failures have not been baseline-triaged; PDF browser tests were not reached.
`pnpm test:quality` passed (exit 0). No VS Code/native suite was launched,
per the explicit Host GUI handoff constraint.

## Issue #982 — Chat/Edit dismiss closes only the handoff's text tab

Dismiss used to close the first text tab of the note in `tabGroups.all`, so a
reader's own Open as Text tab in another column could be closed (or prompt to
save) instead of the mirror a Chat or Edit handoff opened. A first fix that
remembered the mirror's column was not enough: a column number is positional
(closing an earlier column renumbers it), `showTextDocument`'s
`viewColumn: Active` is its default and does not stop it from revealing the
reader's tab under `workbench.editor.revealIfOpen`, Cursor's override-only Edit
opens its tab without `show()`, and a per-note map shared one entry between two
handoffs.

Each Chat or Edit now makes a `MirrorClaim` (`src/host/handoff-mirror.ts`) just
before it can open a tab. The note's text tabs that exist then are the
reader's; only a tab that appears while the opening step runs, and for 500 ms
after it, is claimed (by `onDidChangeTabs`, so a tab whose event arrives after
Cursor's command returns is still caught). One claim spans Edit's override-only
attempt and its handoff fallback, and a replacing Edit inherits the claim of
the one it replaces. Dismiss closes only the claimed tabs that are still open,
by `Tab` object (verified in VS Code 1.148: the same object survives closing an
earlier column, a move to another group makes a new one). Without a claimed tab
nothing is closed: a revealed reader's tab is left alone and the reader stays
on it. Dismiss no longer opens a tab to close Cursor's prompt bar, and the
tab that clearing a stashed bar before the next Edit has to open is closed
again (no claim owns it, so it would otherwise stay as a stray).

Known limit: a mirror the reader drags to another group counts as gone and
stays open. Guessing which tab it became could close the reader's own, which is
#982 itself.

Verification: `pnpm check` passed (exit 0; the Markdown suite ran 4,231 tests
with none failing). The new unit tests
in `handoff-host.test.ts` (the mock now creates tabs, reuses a same-group tab,
reveals another group's under `revealIfOpen`, and `tabGroups.close` throws for a
tab that is not open, as VS Code does) and `cursor-bridge/*.test.ts` fail with
dismiss restored to first-match or column-based closing. A scratch extension in
VS Code 1.148 ran the claim and the handoff surface against real tab events:
plain open, reveal, renumbering, drag, a late tab, a prompt id with a live
mirror, and a stashed prompt bar cleared later. Cursor's own Chat/Edit handoff is not
exercised by any of this; Host GUI in Cursor is unverified.

## Follow-up to #982 — the dragged mirror and the Edit-end watcher

Two limits #987 left. **The drag.** A mirror dragged to another group counts as
gone and stays open. The owner's rule for following it: adopt the opened tab only
when one `onDidChangeTabs` event both closes the claimed tab and opens a text tab
of the same URI. It does not hold in VS Code 1.148, so the drag case stays as
it was. The extension host has three `onDidChangeTabs` fire sites
(`$acceptTabOperation`, one per operation kind), each carrying one tab in one of
`opened`, `closed` or `changed`; a move can never share an event. Probed with a
scratch extension and a real mouse drag over CDP (Playwright, as `test/vscode`
drives VS Code): two drops on the other group's tab bar and one on its editor
body each gave `opened` (new group), `changed` (new group, now active), `closed`
(old group), three events, the last one about 10 ms after the first; the
`moveEditorTo{First,Next,Previous,Right,Left,Last,Below}Group` commands and
`moveActiveEditor` gave the same order. Pairing across events (an `opened`
followed by a `closed` of the claimed tab) would also match a reader who opens
the note to the side and then closes the mirror, which is the guess #982
forbids. Cursor's fork was not probed; it is built on a VS Code of the same
vintage. No code or spec changes for the drag: the existing "dismiss leaves a
mirror the reader dragged to another group" spec pins the behaviour.

**The Edit-end watcher** (`src/host/cursor-edit-end.ts`) still took any text tab
of the note for the mirror. A reader's own text tab in another group kept the
Edit alive after the mirror closed (it ended only when every text tab of the
note was gone), and activating it was not "leaving the mirror". It now takes the
handoff's claim (`HandoffSurface.watchEditEnd(uri, onEnd, prompt, claim)`; the
claim is the one dismiss later gets) and asks it three things in place of the
URI test: a closed tab counts if the claim owns it, the mirror exists while a
claimed tab is open, the reader has left when the active tab is not a claimed
tab (or the active editor is not the note). With no claimed tab, because Cursor
ran the Edit in a text tab the reader had (`show()` reused it, or revealed it
under `workbench.editor.revealIfOpen`), the watcher follows that tab instead,
as on main: `TabClaim` remembers the reader's note text tab that is active when
the opening step ends (and while tab events arrive in the claim's window),
by `Tab` object, and `reusedTab()` hands it to the watcher. The dismiss
status-bar control stays while it is active, and the Edit ends with
`restore: false` when the reader leaves or closes it. Dismiss never closes it:
`close()` still takes only claimed tabs. The tab is taken when the step ends,
not when the watcher is armed, so it does not depend on which of two 500 ms
timers fires first (a first version took it in the claim's late timer, and a
spec showed the watcher's first poll could run before it). Verified in VS Code
1.148: right after `await showTextDocument` on a tab the reader had, in the same
group or revealed in another, `activeTabGroup.activeTab` is already that `Tab`
object, and it still is 500 ms later. When no reader tab is active at that point
(the Lumiere tab still is), there is no tab to follow and the watcher ends after
its 500 ms grace with `restore: false`.

Verification: new specs in `handoff-host.test.ts` (a reader's text tab closed in
another group; activated; the mirror gone while it stays; a mirror that arrives
late in the claim's window; the Edit run in the reader's own tab, same group and
revealed in another, which stays while that tab is active and ends with
`restore: false` when the reader switches away or closes it; no reader tab
active, which ends after the grace) and `cursor-bridge/host.test.ts` (the watcher
gets the claim dismiss later gets, also for a replacing Edit). With the previous
URI-based watcher restored, four of the first group fail; with the claim dropped
from `armEditEnd`, the two plumbing specs fail; with the claim's late window cut
to 100 ms, the late-tab spec fails; with the reused-tab watcher removed, or no
snapshot when the step ends, the three reused-tab specs fail, and with a leave
that restores, the two switch-away specs fail. Cursor's own Edit
is not exercised; Host GUI in Cursor is unverified.

## Mermaid menu after a label selection is cleared — 2026-12-04

Opening a menu on a selected label left `hasSelection: true` on the diagram.
On the next menu in that diagram, if there is no label to capture, the diagrams
plugin removes its override so the editor's current selection decides. The
unit test opens a label's menu, clears the selection with a click in prose,
then opens the menu on blank diagram space. Before the fix the capture range
was empty but the menu still offered Copy link to this. It now hides the item
and offers it again for a selection in the prose.

## Cursor handoff regressions — 2026-12-04

Tab ownership now ends at each opening step. Host unit tests reproduced
dismiss closing a reader's immediate split, a tab first seen after a no-op,
both candidates during an ambiguous open, and a split when `show` revealed
a reader tab elsewhere. Dismiss now takes just the unique new tab present
during the step (in the returned editor's column for `show`). A delayed tab
notification is distinct from a tab first seen after return: the latter can
keep Edit alive but is never closed. The host unit tests pass; no GUI run.

The leave watcher also reproduced a focus jump: with Live Preview still
open, prompt cleanup showed the mirror again after a switch to another
column. Cleanup now runs the prompt command in the already active text
editor of the note or defers it, instead of focusing another column. Tab
close preserves focus, as does restoring Live Preview if the reader moves
while the prompt closes. Covered with the host fake, not a Cursor window.

The fallback case reproduced in the host fake too: if the first attempt
opened a temporary tab and `show` then reused the reader's tab, the watcher
reported an end after 550 ms with the Edit still active. The watcher now
follows only the final opening step's tab. Two unit tests cover closing the
temporary tab or switching back to it. Dismiss still closes leftover tabs
from the failed attempt, never the reader's reused tab.

Verification: `pnpm check` passed, including all 4,283 Markdown unit
tests. Browser, quality, VS Code and live Cursor checks were not run here.

### 2026-12-04 — Properties controls on first mount

The sheet binds its heading menu and row ordering to the owning editor's
scroller while it builds the widget. The sheet has no ancestors yet at that
point. In `first-mount.test.ts`, both a heading right-click and a type-icon
drag did nothing before the fix; both now work without a second render.

### 2026-12-04 — Properties height in a scrolled-away panel

CodeMirror kept 1,363 px for an offscreen sheet after disclosure from
another panel changed the sheet's estimate to 69 px. Live Preview now
updates just that block decoration when the stored height differs.
`offscreen-height.test.ts` checks collapse and expansion against a real
CodeMirror height map in jsdom, with no change to the other block or to the
editor state on a repeated answer.

## Live Preview: test parse handoff across an edit (2026-12-04)

Reproduced the [Windows unit failure](https://github.com/t04dJ14n9/Lumiere/actions/runs/47256383134/job/144784596704)
by advancing `Date.now()` by 11 ms per read during the edit. CodeMirror maps
the old parse fragments through the edit, but `LanguageState.apply` gives
`ParseContext.work` only 20 ms before taking a partial tree. The field had
published 10,057 characters; the background parse reached 60,078. The edit
returned 59,972 and reused the unchanged paragraph past 50,000.

The handoff test checks that paragraph's identity at its mapped position.
Temporarily reparsing the same prefix from scratch failed the identity check
despite identical syntax. The table-index test had the same timing assumption
(39,968 instead of 40,000 with a 21 ms clock step); it now checks that more
tables are indexed and that the count matches the edited prefix. Neither case
requires a change to the editor.

Verification: workspace typecheck and lint passed, as did all 4,274 Markdown
unit tests. No browser, quality or VS Code suite was run for this change.

## 2026-12-05 — Mermaid label math

A sanitizer regression test found inline styles surviving on MathML. Allowed
renders now strip style attributes on math and its descendants as well as
nested style elements. The diagram's own SVG styling stays available.

With Mermaid 12.4 in jsdom, a flowchart database stored `$$a &lt; b$$` and
KaTeX rejected the ampersand. TeX relation commands produced MathML operators.
Quoted-label tests caught changes to the shipped spelling of math spans before
Allow and in literal-text diagrams. Only the affected trusted math paths now
rewrite them.

The Allow prompt now shares the quoted-label scanner's comment and metadata
boundaries. Two regression tests exposed a prompt for a front-matter title and
a second mounted diagram retaining its untrusted render after Allow.

A browser check drew label math after Allow in flowchart, sequence, class,
state, requirement, kanban, block, mind map and ER diagrams. Before Allow, a
class diagram with `<` or `>` in label math fails with Mermaid's KaTeX error,
in the guard with its Allow button, since its math goes to Mermaid as typed.

Verification: `pnpm check` passed with 4,342 Markdown unit tests, as did
`pnpm test:browser` (Markdown 514, PDF 250) and `pnpm test:quality` (11).
`pnpm test:vscode` passed on a rerun (Markdown 32, PDF 30, 2 skipped). In its
first run, the three specs after the window reload failed under load from
another worktree.

### PDF Save and Keep mine — round-three fixes, 2026-12-04

All six findings from [PR #985](https://github.com/t04dJ14n9/Lumiere/pull/985)
reproduced in unit tests before the fixes (`6b357a6b`, integrated with main).
The same scenarios on `origin/main` (`74e61b87`) distinguished these cases:

- Save wrote over a change already read by the watcher only with the PR's
  confirmation hold. Both versions could trust a stale hash during debounce.
- On both versions, confirmation opened on A could request and write B's
  export. Main had no hold; on the PR a rejected reply could release it.
- Only the PR retried cached A over C. Both versions could request a fresh
  export of an unrelated load after a write failure. Retry now rechecks the
  disk target for retained bytes and only re-exports the original load.
- Only the PR's Keep mine resync reused a pre-rename byte read; main did
  not write during that reload. The post-write reader now opens the new file.
- Only the PR held back a repaired PDF after a rebuilt page's read failed.
  A new page now invalidates its predecessor's request before reading.
- Both dropped oversized exports silently; only the PR then stranded reloads.
  The viewer reports the existing size limit through the validated failure path.

Verification: 81 tests in the two affected files passed under Vitest; the
package's native PDF unit suite passed 1,382 with one optional fixture absent.
Workspace typecheck, lint and localization checks passed. Browser, quality,
and VS Code suites were reserved for the separate runner.

## Inline zoom integration (4 December 2026)

Mermaid fences register one renderer. Its drawn SVG gets the session zoom
controls, while the editor's diagram selection extensions still handle label
selection and source projection. Image zoom remains in Embeds. The merge
leaves the Properties redraw and PDF keyboard-focus fixes unchanged.

Verification: `pnpm check` passed, including 4,388 Markdown unit tests.
The browser, quality and real-VS Code suites were not run for this merge.

The inline zoom review moved controls to the first pointer, focus or modified
wheel interaction. Existing editor listeners route to the registered renderer;
ordinary drawing installs no zoom listeners, stores, controls or subscriptions.
A non-100 Mermaid default changes the drawn SVG without a second measure.

Callout and transcluded Mermaid fences now use the same default and source
zoom as standalone fences, with controls beside the individual fence's Inspect
button. Image zoom belongs to the inclusion. Zoom changes invalidate widget
heights, wheel gestures anchor both axes, and zoom labels are not note text.
Unit regressions cover these paths; the narrow split geometry case extends
`mermaid-toolbar-overlap.spec.ts` and needs a browser run.

Verification after the ten review fixes: `pnpm check` passed on Linux,
including all 4,406 Markdown unit tests. Browser, quality and real-VS Code
suites were left to the separate suite runner.

## Inline zoom, round-2 review fixes (5 December 2026)

Each finding of the second review of #1011 got its own commit:

- **Keyboard on an inline image's buttons.** With focus on `+` and the
  caret in the line, Enter split the line, and Tab indented it. The inline
  widget now ignores key events from its buttons and fields, and the Tab
  capture leaves a focused button alone. A throwaway browser check (not
  committed) reproduced the inserted line break before the fix. After it,
  Enter and Space pressed `+` (100, then 110, then 125 %), the text was
  unchanged, and Tab moved the focus to Fit. Inspect had the same gap on
  main.
- **Image zoom keyed by link.** The owner chose to key an image's zoom by its
  link and written size, as a diagram's is keyed by its source.
  - This fixes the reused inline widget, the sorted table, the revealed
    callout and the off-screen reload in one change, since each of them drew
    the image with other DOM.
  - `widget-occurrence.ts` and the shell-reuse guards it needed are gone.
  - Two identical links now show one zoom (manual test step 8 updated).
- **Size keys on a zoomed image.** They step from the width the image shows
  (`|200` at 200 % becomes `|425`). `+` never shrinks an image zoomed past
  the column.
- **Bar room at a large font.** It scales with the font of the image's line,
  read once when the buttons are set up. At 40 px, a 100 px image shows
  Inspect alone, and a 300 px image at 25 % keeps every button inside.
  Checked in the browser harness.
- **Touch on nested diagrams.** Recorded as a limit, which Inspect inside a
  callout already had, rather than given a new reveal mechanism.

## Inline zoom, Codex review fixes (5 December 2026)

A Codex review of #1011 (the third review round) found six issues; each fix
is its own commit, with a unit test that failed first:

- **Table keys.** Space on a zoom button in a table cell opened the selected
  cell and typed into it. The table keyboard now leaves keys whose target is
  a button or field in a cell's rendered content.
- **Relative links.** The image key is now the file its link resolved to
  (`data-file`), not the link text.
- **Other drawings.** Drawings of a zoomed key are set up when it leaves
  100 %, so the one the reader did not hover follows it too.
- **Size keys.** A size key resets the zoom of the key it writes to, so a
  zoomed `|200` stepped back to 200 ends at 200 px.
- **Font.** The bar's font is read again each time the bar is sized.
- **The round-1 browser test** ("all seven actions fit a narrow diagram at
  a large note font"): the owner approved keeping it (5 December 2026).

## The selection and the caret blend as in Obsidian (owner decision, 2026-12-05)

Owner report: "the cursor and the text selection box do not blend in
smoothly". In Live Preview the tint hugged the glyphs (19 px on a 24 px line,
#984) with 4 px rounded corners (#955), while the caret filled the whole 24 px
line box (#1008), so at a selection's end the caret overhung the tint by about
2.5 px above and below. The owner chose to match Obsidian.

Measured on Obsidian 1.15.1 (16 px font, line height 1.5; from screenshot
pixels): the tint fills each row's line-height box (24 px), not the glyph box
and not the line's padding; consecutive plain rows touch, and gaps appear only
where a line has padding (a heading's top, a list line); the corners are
square; a non-final row runs a space-wide stub past its last character. The
caret (Vim off, collapsed or at a selection's head) is a thin line as tall as
the character's font box (18.5 px; 30 px on a 25.9 px heading), centred in
its row, so it never leaves the tint. The Vim block is also font-box tall; in
visual mode the tint runs on under it, its outer edge flush with the block's.

Done, in two commits:

- Selection: the first row's top and the last row's bottom are the line's
  content box again, so rows tile the line-height box and a heading's padding
  stays untinted. Removed: glyph tightening (`selection-ink.ts`,
  `tightenTextRect`, `typographicHeight`), `lineHeightRow`, `shapeSelection`,
  `squareAtCarets`, `SELECTION_RADIUS`, the `mw-selection-square-*` classes and
  the radius rules in `base.css`, and the text-to-text half of `closeSeams`
  (rows meet by themselves; the widget half stays). Kept: a list line's tint
  starts at its marker (#955); the list-indent spacer does not stretch a row
  and inline images and formulas are measured through their replaced
  descendants (#984).
- Caret: `CaretAppearance.fillsLine` is true only for the `vscodevim` profile.
  Every other caret is the glyph box CodeMirror reports for the character,
  cut to its row (`withinRow`). A native caret with Vim off has no profile
  (it used to fall back to `vscodevim`) and now follows Obsidian's; the
  `vim.caretStyle` setting belongs to the Vim plugin and is not read without
  it. In Vim's visual mode only a line-filling caret leaves the character
  under the block untinted: Obsidian's shorter block would otherwise leave
  notches above and below it.

Specs that asserted the reversed behaviour changed with it:
`multiline-selection.spec.ts` (wrapped rows, nested and CJK lists, a heading:
the band fills the line-height box; the unused `square` field became a
border-radius check), `selection-inline.spec.ts` (the band fills the line box
instead of hugging the content) and `gutter-selection.spec.ts` (Vim's block no
longer takes the empty line's stub under the default profile). A unit test pins
that the selection CSS has no radius. `test/vscode/vim-caret.spec.ts` and
`vim-caret-vscodevim.spec.ts` set `caretStyle: "vscodevim"` and are unchanged.

Not matched: a list line's 1.2 px vertical padding is within the 2 px the
layer ignores, so it is tinted and list rows meet; Obsidian leaves it, which
shows as a 2.4 px gap between list rows. The vscodevim tint rule (the character
under the visual block left untinted) has no browser spec of its own; it is the
pre-existing behaviour behind a profile test.

Verification: `pnpm check` passed. `pnpm test:browser`: Markdown 514 passed,
PDF 250 passed. `pnpm test:quality`: 11 passed and the large-vault test passed.
`pnpm test:vscode`: Markdown 32 passed, PDF 30 passed and 2 skipped.
Before and after screenshots of a one-line selection, a two-line selection and
Vim visual mode (dark theme, 4x) were taken in the browser harness.

### VS Code's selection and cursor colours (5 December 2026)

The owner asked for the selection and cursor colours of VS Code's built-in
editor. On light and dark themes the selection is now
`editor.selectionBackground`, or `editor.inactiveSelectionBackground`
without the focus. It is still drawn in front of the text, blended with
`lighten` on dark themes and `darken` on light ones. The `obsidian` Vim
block takes `editorCursor.foreground`. High-contrast themes keep the accent
tint.

A throwaway harness screenshot used Dark Modern and Light Modern's colours.
It shows #264f78 and #add6ff as exactly those pixels, with the background
around them unchanged.

Verification:

- `pnpm check` passed, including 4,280 Markdown unit tests.
- `pnpm test:browser`: Markdown 514 and PDF 250 passed.
- `pnpm test:quality`: 11 passed.
- `pnpm test:vscode` was not rerun after the colour commit (CSS and caret
  variables only). Before it, it passed: Markdown 32, PDF 30, 2 skipped.

### Selection colours, Codex review fixes (5 December 2026)

A Codex review of #1033 found that `lighten` and `darken` let a selection
vanish over a background painted in CodeMirror's scroller when the theme's
colour is darker (lighter) than it, and that Mermaid labels took a theme's
see-through colour. The layer is now screened on dark themes and multiplied
on light ones and still takes VS Code's colours; Mermaid labels keep the
opaque accent mix.

The scroller is a stacking context, so the layer blends only with what it
paints. A first attempt that derived the layer's colour from the editor
background was dropped before it was pushed: in the browser harness it
showed that derived colour itself over plain text. With the theme's colour
as the layer, plain text measures exactly #264f78 / #3a3d41 (Dark Modern)
and #add6ff / #e5ebf1 (Light Modern), a translucent #3392ff44 is that token
laid over the background, and a #202020 selection on #404040 shows as
#202020. Over inline code and highlights the selection changes the
background in every theme tried.

Findings 4 and 6 and the PARITY nit of that review are fixed below; findings 2
and 3 are not changed, because both already exist on main (8f1a4370).

### Caret and selection, Codex review fixes, second round (5 December 2026)

- Finding 6: a `CaretModeSource` that names no `profile` is VSCodeVim-shaped
  again, as its documentation says. Lumiere's own Vim-off source names
  `obsidian`, so the native caret keeps Obsidian's height. The unit test for the
  fallback fails on the previous commit.
- Finding 4: `CaretView` compares the source's profile with the one it drew
  with on every update, the selection layer's update predicate redraws when the
  cursor block starts or stops taking its character from the tint (a profile or
  a mode change), and the caret layer removes a variable the new appearance does
  not set. `caret-view.test.ts` fails on the previous commit, and on main:
  a `codemirror` caret keeps its profile and its `--caret-foreground` after a
  switch, and after normal mode gives way to insert. On main the `obsidian`
  profile's accent override stayed the same way, so the variable leak is older
  than this change; the stale selection cut-out is new, because main's tint
  ignored the profile.
- PARITY: the caret height comparison with Obsidian is a manual screenshot
  measurement. The browser specs assert the tint heights and a caret's left
  position and width, not its height.
- Finding 2 (a wrapped row's boundary beside a tall inline) is not changed.
  `visualRows` puts the boundary at the midpoint of the gap between two rows'
  boxes on main as well. A probe of `visualRows` with a 48 px first row (glyphs
  at y=15..33) and a 64 px inline starting at y=48 gives bands ending at 40 on
  main and at 40.5 here, where the wrap is at 48. What this change moved is only
  the first row's top and the last row's bottom. A fix has to know each row's
  leading, which the boxes alone do not give.
- Finding 3 (a notch around the `vscodevim` visual block beside a tall inline)
  is not changed. `isPlausibleRow` is untouched and rejects a 64 px row beside a
  19 px glyph on main as well, so the caret falls back to about 24 px, and
  main's tint left the character's whole column out for every profile in visual
  mode. This change narrows it to `vscodevim`.

Verification: `pnpm check` passed, including 4,285 Markdown unit tests. No
browser, quality or VS Code suite was run for these fixes.

## Repeated chat line links in an open note (2026-12-05)

VS Code can activate a second text tab for a note before delivering the caret
requested by a chat link. When in-place reclaim is enabled, Lumiere waits for
the command selection on this path and reveals it in the existing panel.
An isolated VS Code 1.148.0 run verified repeated jumps to lines 32 and 38,
a jump to line 1, and an already-open second note. Open as Text kept the
native editor on a subsequent command jump.

## Copy Link for Notes in a note (2026-12-05)

Added **Copy Link for Notes** (`lumiere.markdown.copyLinkForNotes`) beside Copy
Link for Agents, which is now titled **Copy Link for Agents** everywhere it is
shown (command id and `copyLinkForAgent.target` unchanged). It copies the
selected lines quoted with `>`, a blank line and a link,
`[Note, lines 12-18](/notes/Note.md#L12-L18)`, and never reaches an agent chat.

It is a host-only command of the core `editor` plugin (`editor/note-link.ts`),
not of `agentBridge`: its menu clause is `plugin.editor`, which stays on while
the agent bridge plugin is off or the minimal preset is chosen, and nothing
loads in the webview or at startup. The text is the pure `shared/note-link.ts`;
the quote is `blockquote`, now exported by `@workshop/agents/handoff` and used
by `notePayload` with the same output. The unsaved and untitled prompts repeat
Copy Link for Agents' (Save and Copy, Copy Text Only, Cancel); a note outside
every workspace folder gets a notice and nothing is copied.

`note-link.test.ts` reads each copied link back through `nativeLinks`,
`localFragment` and `noteLineFragment` (and the editor's `linkParts`) and
checks the same path and lines, including names with spaces, parentheses,
brackets and CJK. `copy-link-for-notes.test.ts` covers the command (clean,
dirty, untitled, outside a folder, stale selection, agent bridge off), and the
contribution tests pin the menu position (`0_agent@2`, with Selection Actions
at `@3` and Look Up at `@4`) and the palette entry. No browser or VS Code
suite was run for this change.

## Raw HTML images from the note's folder (2026-12-06)

A README's centred figure, `<p align="center"><img width="90%"
src="figures/a.png"></p>`, showed as a broken image: the page asked for the
path at its own address, where no vault file is. Render now turns a raw
`<img>` whose `src` is a path into the placeholder a Markdown image renders as
(`data-resource`), in the inert template before the HTML enters the page
(`render/html-images.ts`), and Embeds resolves it from the note's folder. An
address (`https:`, `data:`, `//host/`) or `#id` keeps its `src`.

An HTML block is drawn at first paint, before the first-view features load,
and nothing draws it again on first open (`webview/features.ts`), so Embeds,
when it starts, emits `render/changed` once if a rendered block already holds
a placeholder (`embeds/blocks-drawn-before.ts`). In a throwaway harness run
only the HTML block was drawn twice (tables and callouts once, as before), and
the figure resolved on all of ten first opens at 90 % of its paragraph,
centred.

Raw media and `srcset` (same branch). A raw `<video>`, `<audio>` or
`<source>` `src` path and a `<video>` `poster` move to `data-resource-src`
and `data-resource-poster`, and Embeds sets the resolved URL on the author's
own element (`embeds/html-media.ts`), so its `controls`, `loop` and size stay;
a `<source>` resolved after insertion makes its media element load again. A
missing file leaves the attribute empty and says why in the element's title.
Embeds' own player (`showMedia`) is not used: it would nest a second player
inside the author's. A `srcset` that names a file is dropped (it wins over the
resolved `src`), as is a `<picture>` source that names a file; density
selection is lost for such images. In a throwaway harness run a block
`<video controls loop width>` and a `<video>` whose first `<source>` is missing
both played on first open, the missing source titled.

Codex review (read-only) found, and this branch fixes: a note could set
`data-resource-src` itself on a trusted iframe and have Embeds replace its
checked HTTPS address with a vault file (Render now drops the note's own
attributes, and Embeds follows them only on media); a `<picture>` whose local
`<img>` Embeds wraps lost its sources' selection (they are dropped, so the
image shows as written); `#t=30` was lost and `?v=2` was looked up as part of
the file name; and raw media did not retry when a missing file arrived or
reload when it changed (`withHtmlMedia` now runs them with the pass's embeds).
`<track>` is left unresolved: a caption file is fetched same-origin, and vault
files come from another origin. Its claim that a nested README resolves
`figures/a.png` from the vault root first is how Markdown images resolve
too; unchanged.

Image controls (owner request 2026-12-07). The image's zoom buttons and
Inspect now look like a Mermaid diagram's: separate bordered, muted buttons
at 0.6875em, Inspect by name, instead of Obsidian's frosted bar. They stay
over the image's top-right corner (an image has no reserved row), with an
opaque background there; an image under 72 px keeps `⤢` so the button does
not cover it. `embed-actions.test.ts` pins the new look.

Verification: `pnpm check`, both browser suites (515, 250), the quality
checks and `pnpm test:vscode` (32 + 31 passed, 2 skipped) passed.

## Extension host bundle: no CodeMirror view or language (2026-12-07)

The extension host loaded `@codemirror/view`, `@codemirror/language` and
`@codemirror/lang-markdown` at activation in every window, although only the
editor needs them. The chain was `host/bootstrap.ts` → `plugins/host.ts` →
`tasks/host.ts` → `tasks/edits.ts` → `markdown/table-cell.ts` →
`markdown/dialect/index.ts` → `dialect/language.ts`. `tasks/edits.ts` only
wants `selectionCoversTable`, but `table-cell.ts` took `markdownParser` from the
`./dialect` barrel, which re-exports `language.ts`, and that module builds its
`Language` as it runs. `plugins/dialect/host-definition.ts` already says these
must stay out of the host and imports `dialect/parser` for that reason.

`table-cell.ts` now imports `./dialect/parser`, the same `markdownParser`
object, so table behaviour is unchanged. `markdown/html/comments.ts` also uses
the barrel; it is not in the host's import graph, so it is left alone.

Size of `dist/extension.js` from `node scripts/build.mjs --production`:

|                     |           bytes |
| ------------------- | --------------: |
| main (before)       |       1,052,820 |
| this change (after) |         886,556 |
| saved               | 166,264 (15.8%) |

A read-only Codex review measured the same two numbers by redirecting only that
import. Activation time was not measured; the saving is bundle size, and the
removed modules ran at activation.

`scripts/build.mjs` now fails when the host output holds code from any of the
three packages (`hostExcludedImportChain` in `scripts/bundle-checks.mjs`,
unit-tested in `test/unit/bundle-checks.test.ts`), next to the check that
`links/host.ts` is bundled from this checkout. The message names the package,
prints the import chain from `src/extension.ts`, and says to import from a
module that does not reach CodeMirror or to keep the code in the webview.
`@codemirror/state` and `@codemirror/collab` are the host's own and are not
excluded. With the old import put back, both `node scripts/build.mjs
--production` and the development build fail with the chain above (through
`table-cell.ts` and `dialect/index.ts` to `@codemirror/language`); with the fix
both pass. The offence is judged by the output's `inputs` with
`bytesInOutput > 0`, and the whole import graph only explains how the file was
reached: a Codex probe, an unused `export { EditorView } from
"@codemirror/view"` in `table-cell.ts`, leaves the host at 886,556 bytes with no
`@codemirror/view` code in it, and passes in the production and the development
build (the first version of the guard failed it). A unit test pins that case.

`scripts/bundle-baseline.json`: the "extension host" row is 886,556 (was
978,413). The package job fails the host above 10% over its baseline, and the
old baseline would have let the host grow back to 1,076,254 bytes; the new one
stops it at 975,211. The other rows are left as they are: they have drifted for
reasons that are not this change (the webview entry is 37 KB over), and a bulk
`--write-baseline` would hide that.

Codex reviewed the change (read-only). It reproduced the size saving, and
found the first guard rejected an import esbuild tree-shakes out; the guard now
judges by the host output's `inputs` with `bytesInOutput > 0` and uses the
import graph only to print the chain.

## Deferred vault warm-up for the active tab (2026-12-07)

`obsidianCompat` starts at activation (it is not a deferred window feature)
and called `prepareActive()` at once and on every tab change. The note comes
from `activeEditor.note()`, which also reports a plain text tab, so a
`README.md` restored as the active tab in VS Code's own text editor (the owner
supports Markdown in the text editor through `workbench.editorAssociations`)
made `VaultConfigs.prepare()` call `vaults.forDocument()`. With no vault marker
the workspace folder is the root, so VS Code startup started the parser worker
and a `VaultIndexer` over the workspace although no Lumiere editor was ever
opened. The indexing is background work that reuses cached metadata, so this was
a startup cost, not a blocking reparse on each tab change.

What changed: the warm-up of the active tab is deferred. At apply the plugin
does nothing for the active tab except to note which one it is (a tab query,
no I/O). It starts one timer in its own context (`WARM_UP_DELAY_MS`, 3 s). When
it fires, the plugin prepares the note that was active at start and the one
active then, each once, and follows `onNoteChanged` from then on. Both notes are
needed: with a restored text tab in vault A and a Lumiere panel opened in vault
B inside the 3 s, sampling only the then-active note would never open A, and
Choose Vault for Graph (`graph/choose.ts`) lists only opened vaults, while main
opened A at activation. A note the plugin already prepared (an open panel at
apply, an `editor/opened`) is skipped: for a loose file each lookup lists up to
1,000 siblings. Stopping the plugin clears the
timer and the subscription. `editor/opened`, `vault/resolved` and the vaults
already open still prepare at once, and so do the notes of the Lumiere panels
`editors.all()` lists at apply (see below).

What did not change: a window whose active tab is a Markdown text file still
indexes its vault, a few seconds after start instead of during it, and with no
Lumiere editor open. This change does not stop indexing in such windows. It
also moves a cost into the first 3 s: a text tab switched to Lumiere, or a `[[`
typed in it, inside that window finds a cold vault where main, which started
the vault at activation, found a warming one. Tab changes inside the 3 s are
not followed; only the two notes above are prepared when the timer fires. A
text tab switched to Lumiere inside the 3 s can also wait on the first
`.obsidian` reads, because that I/O is still outstanding (the timer is not
what it waits for).

An open Lumiere panel when the plugin starts. A setting switches the plugin on
through the workbench switch, after the panels it serves opened (their
`editor/opened` is past). A panel reads its settings by document URI, and
`cachedOverrides(uri)` finds nothing until `documentRoots` has that URI, so
preparing only the vault roots left such a panel on defaults, for example with
`propertiesInDocument: hidden` ignored. The plugin now also prepares
`panel.document.uri` for each panel in `editors.all()` (`editors` is an optional
injection, as `linkUpdates` and `marp` use it). Plain text tabs are not in that
list. Preparation ends in `configuration.invalidate()`, which makes the panel
read its settings again.

Tests, `test/unit/obsidianCompat/host.test.ts`, with the fixture's new
`activeNote`, `openRoots` and `panels` options, a `lookups` record of vault
lookups and a `changeActiveNote` helper, and mock timers: no vault lookup, read,
watcher or warning for an active README with no open vault until the delay has
passed, tab changes before it ignored, then exactly one lookup for the active
note; the restored tab's note and the then-active note of another vault are both
prepared; an active panel prepared at apply is not prepared again; after the
delay the tab changes are followed (a missing note is not) until the plugin
stops; nothing happens if the plugin stops before the timer fires;
vaults already open, `editor/opened` and `vault/resolved` still prepare at once;
and switching the plugin off and on again around an open panel and a changed
`app.json` applies the settings to the panel without preparing the active tab.
Each fails on the code it guards against: a start-up `prepareActive()`, a
missing `clearTimeout`, sampling only the then-active note, and a second
preparation of the same note.

Known issues, all older than this change. A first attempt on this branch made
completion, the Quick Switcher and link following wait for the vault's
`Vault.settled()` (one second, five for a link). It was dropped: `settled()`
includes the parse queue, so a warm vault with one changed note paid the whole
limit (1,001 ms and 5,002 ms measured), and past the limit the duplicates came
back. The hazards below belong to opening a vault cold, which any panel opened
in a fresh window does. Before dropping the attempt, a scratch run of the three
scenarios against main's source (`24663e4e`) with a Lumiere panel opened
directly and no Markdown tab active reproduced each of them, so none is
introduced here:

- Following `[[Target]]` while the vault is still listing creates a duplicate.
  `Home.md` is open in Lumiere and `Folder/Target.md` is not listed yet, so the
  index finds nothing and `links/host.ts` calls `navigation.resolve` with
  `create: true`. Its file-system fallback (`host/navigation.ts`,
  `resolveNavigation`) looks only at the vault root and the note's folder, and
  creates `Target.md` at the root.
- The Quick Switcher's Create row goes stale. The picker lists "Create Target"
  while the vault lists, the listing then delivers `Folder/Target.md`, and Enter
  on the displayed row still creates: the accepted row is not checked against
  the index again. The same holds when the picker opened after a wait.
- The first `[[` completion is partial. The panel's `suggest/host.ts` returns
  nothing for a name the listing has not delivered, and VS Code's native
  completion does the same for a text tab whose vault is cold.
- The Outgoing Links view's Create command resolves by file system alone, so an
  unresolved link clicked before the listing ends can create a duplicate too.
- First-panel cases: Search Vault can show a false zero before the index is
  ready (that view is being removed in another PR), and switching a text note to
  Lumiere can flash its hidden properties for one first paint, because holding
  the paint for the `app.json` read would slow every note's opening and speed
  comes first.

A fix for these belongs in its own change, at the decision point (navigation
creating a note, the Quick Switcher accepting a row), with a promise for the
listing alone: `Vault.settled()` is the wrong one.

Codex reviewed the branch four times (read-only). The final pass, asked only
for flows worse than main, found three; two are fixed above (the note active
at start is warmed up too, and a note is prepared once) and one is the stated
cost of switching within the first seconds.

## Copy Link for Agents and Notes in the diagram inspector (2026-12-07)

In a note, Copy Link for Agents and Copy Link for Notes on a Mermaid diagram
refer to the label selected in it, mapped to its source in the fence, or the
whole fence across several nodes. In the full-screen Inspect view they did
neither, for one reason: the view is a modal `<dialog>` appended to the page
body, outside the editor's DOM. Three things read the editor's DOM, and each
missed it:

- the menu context (`webviewSection`, `hasSelection`) is stamped on the
  editor's element, which a right-click in the dialog never passes, so
  VS Code's menu offered neither item;
- `projectDiagramSelection` accepts a selection only inside
  `view.contentDOM`, so a label selected in the clone was ignored (and
  dropped the remembered one as foreign);
- `captureSelection` then fell back to the editor's own selection, the hidden
  caret behind the modal: an empty one copied nothing, silently.

The palette commands are RPC and never needed the DOM, so they work once the
projection does; neither command has a default keybinding.

`diagram-dialog.ts` records the open dialog (its clone and the drawing in the
note it was cloned from) in `inspected-diagram.ts` and clears it in its one
`close()`. `inspected-selection.ts` is what `editor/projectDiagramSelection`
now answers: while a dialog over this view is open it is the only context, so
a selection or remembered label in the note behind it is ignored; the label
selected in the clone maps through the same `selectedDiagramSource` that
`liveDiagramSource` now uses (the fence for several nodes or no match), and
with nothing selected the whole fence is referred to. With no dialog open the
projection is the note's own.

A menu opened in the dialog is given its own `data-vscode-context`, a section
of its own (`diagramInspector`, `inspectorMenuContext`) and `hasSelection`
true, because nothing selected still means the whole diagram. Only the two copy items'
`when` clauses name the section; reusing `markdownContent` would also have
offered Format, Highlight and Insert (which edit the note behind the modal)
and Look Up (a stale word from the last note menu). No new text, button,
command or setting, so there is nothing to translate.

Known limits: the inspector keeps no memory of a label across the command
palette's focus change: the DOM selection is read live, and a collapse would
refer to the whole diagram. The projection is shared, so the IDE context
packet and the public `selections.capture` also see the inspector's diagram
while it is open. A diagram in a callout or an embedded note is handled below.

`inspector-selection.test.ts` pins one label, two nodes, nothing selected, a
selection behind the modal, parity with the note's mapping, the note's own
selection after close, and the dialog's menu context; `contributions.test.ts`
pins that only the two copy items match the lightbox's section. Verification:
`pnpm check`. Not run: the browser, quality and VS Code suites. Unverified
without a real webview: that VS Code reads `data-vscode-context` from a
modal's top layer for its `webview/context` menu, that the palette leaves the
dialog's DOM selection standing, macOS's secondary click selecting the word
under the pointer inside the dialog, and real `foreignObject` labels in the
clone.

## The diagram inspector in callouts and embedded notes (2026-12-07)

Review of the record above found two diagrams it did not reach, and a test that
was too loose.

A callout is one CodeMirror widget for the whole quote, so `posAtDOM` of a
diagram in it is the start of the quote and `fenceCode` finds no fence (the
note's own selection mapping has the same gap there: it falls back to the
editor's selection, and still does). `drawing-fence.ts` maps the inspected
drawing: by the position of its widget as before, else, in a callout, to the
one fence of the quote with the same language and the same text, whitespace and
the quote's `>` aside, as the renderer's `data-source` on the drawing. Two
alike fences cannot be told apart, so neither is taken.

An embedded note's diagram has no source range in this note, and used to leave
the projection undefined, so `captureSelection` captured the hidden editor's
selection. While the inspector is open the projection is now never undefined: a
drawing that is no fence of this note gives an empty range at the caret, which
a capture reports as no selection (nothing is copied), and the dialog is not
given the menu context, so its menu offers neither link. The menu context moved
from the dialog's construction to `inspected-menu.ts`, stamped when a menu
opens, because whether a drawing maps is known only then. The embedded-note
test is the `.note-embed` ancestor of the drawing (the embeds plugin's
container), which also keeps a callout's embedded note from matching the
callout's own fence of the same text.

The contributions test used to look for the lightbox's section literally in
each clause, so an item that lost its section restriction slipped through. It
now evaluates every `webview/context` clause (and each submenu's) against the
lightbox's context with `test/support/when-clause.ts`, a small evaluator of the
operators Lumiere's menus use that throws on any other, with every other
Lumiere key on, and asserts exactly the two copy links are offered with a
selection and none without, on and off macOS. Changing Look Up's clause or the
section clause of a copy link makes it fail.

Codex reviewed the branch (read-only) and found the three issues fixed above
(callout fences, embedded notes falling back to the hidden note's selection,
and a menu test that did not evaluate the clauses).

Verification: `pnpm check` passed. `pnpm test:browser`: Markdown 515 passed,
PDF 250 passed. `pnpm test:quality`: 11 passed and the large-vault test
passed. `pnpm test:vscode`: Markdown 32 passed; PDF 31 passed and 2 skipped.

## Decoration-only effects skip the Live Preview redraw (2026-12-07)

`changesMetadata` (`livePreview/invalidation.ts`) treated every transaction
effect except `setEditorFocus` as a request to redraw, so each one rebuilt the
decorations of every indexed block. The default-on Git gutter dispatches
`setHunks` 250 ms after typing stops, so that pass ran after every typing
pause (1,000 blockquotes: 1,000 block visits, no widget built, which the
widget counts in `decoration-cost.test.ts` do not see).

A plugin now registers an effect that feeds only its own state and decorations
with `decorationOnlyEffect(type)` (`src/webview/ui/decoration-only-effects.ts`,
a facet beside `blockRenderers`, which plugins and Live Preview already share
without importing each other). It is called from the `provide` of the state
field that consumes the effect, so the exemption exists exactly where the
effect has meaning. Registered: `setHunks`, `setPeek` (git gutter),
`setBlame`, `setBlameIdentity` (git blame), `setFlashing` (links) and
`setMarkers` (markers); no block renderer, reveal rule or Live Preview
decoration reads their fields. Anything else keeps the full redraw, alone or
beside a registered effect: the renderer contract (README, "Incremental
invalidation") lets an effect ask for a redraw, so there is no closed list.
Find's query effects (display math's source can show without a selection
change) and the pointer's press and release (they change the reveal ranges)
are not registered.

`test/unit/livePreview/decoration-only-effects.test.ts` counts block visits
through a renderer's `showSource` on a 300-block note: each registered effect
visits no block and invalidates nothing; an unregistered effect, a registered
one beside it, `setHunks` without `hunkField`, and Find's `setSearchQuery`
visit every block; a registered effect beside a caret move or an edit
redecorates only what that move or edit touches.

Not changed: `outdatesOffscreenDrawing` still forgets the off-screen inline
drawing for any effect, so a `setHunks` still costs the next caret move a
redraw of persistent off-screen embeds (tall `|WxH` images); only those are
affected. The pointer's press and release could route through the local
invalidation, which the Codex review suggested; it is a separate change.

Verification: `pnpm check` passed, including 4,578 Markdown unit tests. No
browser, quality or VS Code suite was run for this change.

## Decoration-only effects: parse progress and mixed-effect tests (2026-12-07)

Two findings of a Codex review of the change above.

Parse progress. `documentTree` reads CodeMirror's parse from the state, so a
parse that advanced between transactions (the background parse, not yet
published by an effect) reaches `blockIndex` through whatever transaction
comes next. When that transaction carried only `setHunks`, the index found
every block again but `changesMetadata` was false, so the decoration field
kept its old set and the new blocks showed raw Markdown (a 7,000-blockquote
note: 778 blocks indexed and decorated when it opens; after the parse advanced,
7,000 indexed and the decorations unchanged). `changesMetadata` now also returns true when
`parseAdvancedWithoutEdit` (the condition `blockIndex` uses, now shared). An
edit is not counted: `blockIndex` finds only the edit's region again then. A
caret move that is the first to see an advanced parse, which had the same
gap before the change above, is covered too.

Mixed-effect tests. The caret and edit tests checked the reported
invalidations, which pass if the editor then skips the redraw. They now read
the decorations: the block the caret left is drawn again and the one it
entered shows its source, and the edited block's decoration covers its new
extent and source with the blocks after it shifted. A regression test builds
the 7,000-block note and advances the parse with `ensureSyntaxTree`. I
checked each fails against the matching mutation (parse progress ignored by
`changesMetadata`; the decoration field returning its mapped value for any
transaction with an effect).

Verification: `pnpm check` passed. `pnpm test:browser`: Markdown 515
passed, PDF 250 passed. `pnpm test:quality`: 11 passed and the large-vault
test passed. No `package.json` contribution changed, so `pnpm test:vscode`
was not required.

Codex reviewed the change (read-only) and found the two issues fixed above:
parse progress carried only by a decoration-only transaction, and mixed-effect
tests that passed without a redraw.

## Unclosed frontmatter opener (2026-12-07)

A note whose first line is `---` with no closing `---` or `...` line was one
`Frontmatter` node to the end of the note, and Properties replaced the whole
note with an empty sheet: `---\n# Visible body` showed nothing, though the text
was intact. The dialect (`markdown/dialect/frontmatter.ts`) now reads ahead in
the parse's input for a closing line before it consumes any, so an unclosed
opener returns false and parses as Markdown: a `---` on the first line is a
rule, and the blocks after it parse as they do anywhere else. A block parser
cannot step back after `nextLine()`, and `BlockContext` offers only one line of
`peekLine()`, so the read-ahead takes the input from the parser's `wrap` hook
(a `WeakMap` from the parse to its `Input`) and reads it in 4 KB windows; a
closed note reads only up to the window that holds its closing line.

One closing-line grammar. The dialect took `\s*` after the fence and
`headerParts` took spaces and tabs (and its `m` flag took a bare `\r` or a line
separator for a line start), so `---\n# Visible body\n---` with a no-break space
after the closer was one `Frontmatter` node to the dialect and no header to
`headerParts`: Properties claimed the node and drew nothing. Making both
stricter fixed that (the first version of this change did), but it changed
main's parse: with a later rule below, the header ran on to the rule and the
heading under the first fence stopped being indexed. `CLOSING_FENCE` in
`markdown/properties/header-parts.ts` is now the one definition, used by the
dialect, `headerParts` and the caret guard, and it takes what main's dialect
took: `---` or `...`, then any blanks (`\s`, so a no-break space or a `\r`
counts, but not the line break), at a line start. A no-break space closes the
header for all three, as it always did for the parser, and Properties shows it.
Lines end at `\n` only, as Lezer's do, so a closing line after a bare `\r` or a
line separator is no closer to any of them. Tests compare the three over a list
of closing lines, with LF and CRLF, and pin the header that ends at the first
fence with a rule below it.

A long line costs nothing extra, and a line of text costs the search only. The
scan reads 4 KB windows and finds the lines that start like a fence (`---` or
`...`) with one regex per window; only those lines are tested against
`CLOSING_FENCE`, so no window is split into lines and no line is allocated. The
last line of a window, which may go on in the next, is carried: keeping that
text whole made a 4 MiB single-line value quadratic (about 500 ms in review,
against 1 ms on main), so `unfinishedFence` keeps a line only while it can still
become a closing fence and folds the blanks after the fence away, and the
carried text is at most three characters. The tests pin the three-character
bound, that reads are contiguous windows of at most 4,096 characters that add up
to no more than the text (for a 1 MiB value, an unclosed note, and a closing
line of 1 MiB of blanks), the closers that straddle a window edge with every
kind of tail, closers right after a line that starts like one, and 400 random
notes with lines of 4,093 to 4,097 characters against `headerParts`.

A byte order mark. Without the mark an unclosed opener is Lezer's own
`HorizontalRule`; Lezer does not see a `---` after a mark, so the note began
with one paragraph of literal dashes. The dialect now makes the rule itself
for that case, from the mark to the end of the line (a `\r` included, as the
plain rule does), so both read alike; the first-line snapshot declines a rule
at offset 0 either way.

Incremental parsing. Lezer reuses old top-level blocks outside the edit and does
not know that a first-line `---` depends on a line far below it. After the
closing line was typed under an unclosed opener, the old `HorizontalRule` at 0
was reused and no `Frontmatter` appeared until the next full parse; the first
block of a note that opens with `---` can be wrong after an edit anywhere. The
first two versions decided, from the old tree's fragments, whether the edit
could have made or removed a closing fence (the text no fragment covers, then
also the seams where text between two fragments was deleted). Review found stale
trees in that, three times over: a deletion at the end of the note that makes
the closer (no fragment to its right, so no seam); an older fragment that
outlives an undo before the background parse finishes (two fragments start at 0,
Lezer reuses the newer rule, and the check had approved the older
`Frontmatter`); and a seam whose two fragments have the same offset (an edit
across the first parse's 3,000-character stop). Deriving edits from fragments is
too fragile, and it is gone (`touchesClosingFence`, `lineStart`, `lineEnd`,
`editedClosingFence`, `keepsOpener`, `firstBlock`).

The rule in `markdown/dialect/language.ts` is one line and one exception. It
already cut the fragments after the first line when that line was edited (a
first line no fragment covers is one that changed); while the first line is an
opening fence it makes that cut after every edit, so the old first block, the
header or the rule, is parsed again whatever the edit was, and the blocks after
the first line keep being reused as usual (only the first block depends on text
it cannot see). An edit under an opener costs one search for the closing fence,
which stops at the closing line of a note that has one (a closed note: the
header's length) and reads to the end of the note when there is none, and then
the header's own lines. A note that does not start with `---` pays nothing.

The exception, from review of that version, which parsed a 4.5 MB YAML list
header again on every edit below it (44 to 48 ms against 0.1 to 0.4 ms on main):
the old first block is kept when every old fragment that starts the note (`from
<= 0`) has offset 0 and a `Frontmatter` node as its first block
(`startsWithHeader`). The dialect makes a `Frontmatter` node only for a closed
header, so it ends at its first closing line, and an edit after that line cannot
move it; an edit inside the header cuts the fragment there, so Lezer does not
reuse the node. Every fragment must pass, not one: after an undo before the
background parse finishes CodeMirror holds a newer fragment whose first block is
a rule and an older one whose first block is the header, and Lezer reuses the
newer, so one passing fragment is not enough. A rule, or a fragment with another
offset (text was deleted above the header), is cut as before. Lezer still reuses
a node only up to 25 characters before an edit, so an edit that close below the
closing line parses the header again, as on main, and then pays the search too.

Cost, measured against `origin/main` with the same edit (a character typed in
the middle of the note, then CodeMirror's tree finished; medians of 15 edits,
three runs, on a noisy machine, so read the ratios and not the digits). Unclosed
opener, where main's `Frontmatter` node spans to the end of the note and one
line loop reparses it: 1 MB note, main 2.3 to 2.6 ms, this branch 5.2 to 6.1 ms
(once 8.6) (8.3 to 13.2 ms with the first version of the scan, which split each
window into lines); 5 MB note, main 11.3 to 13.1 ms, this branch 75 to 80 ms (33
to 35 ms in some runs). It is not equal to main and cannot be with a scan: (1)
the search reads the note through `input.read`, which CodeMirror answers with
`doc.sliceString`, about 2 ms per MB here (the regex search is 0.2 ms per MB),
so one scan of a 5 MB note is 11 to 15 ms, and a parse that CodeMirror stops and
starts again runs it again (two scans in every other edit at 5 MB, which is
where 74 ms against 33 ms comes from); and (2) the branch parses the note's
blocks (reused) where main had one leaf, which is the cost of an ordinary note:
with the search stubbed out the branch takes 3.4 ms at 1 MB and 28 to 31 ms at 5
MB, and a note with no header at all takes 2.3 to 2.9 ms (main) and 2.8 to 4.3
ms (branch) at 1 MB, 23.6 to 25.5 ms (main) and 20.7 to 26.2 ms (branch) at 5
MB. Main's figure for an unclosed note is low because the whole note is one
node, which is the bug. Closed headers: a 92-character header and a short body,
0.09 ms on main and 0.10 here; a 50 KB header and a short body, 0.28 and 0.39
ms; a 1 MB or a 5 MB body under a small header, main 2.7 to 3.6 ms and 19 to 26
ms, branch 3.5 to 4.1 ms and 21 to 24 ms; under a 50 KB header the branch
measured faster than main (0.7 to 0.9 ms against 2.2 to 3.1 ms at 1 MB, 2.2 to
2.7 against 20 to 23 at 5 MB), unexplained, with the tree checked equal to a
fresh parse. A 4.5 MB YAML list header with a short body, a character typed at
the end of the note: main 0.36 ms, this branch 0.35 ms (the version before the
exception above: 48 ms); under a 1 MB body, an edit in the middle of it, main
3.7 ms and branch 3.2 ms. An edit inside that header is parsed again on both,
main 29 ms and branch 37 ms; an edit within 25 characters below it too, main 16
ms and branch 49 ms, the search and Lezer's restart of a parse that CodeMirror
stopped after its 20 ms budget (the difference to main is the search, 9 ms a
scan, run again by the restart). What would lower the unclosed figure further is
not to scan again for the same text (a cache by document), or a search that does
not read the note through `sliceString`; neither is done.

`parseMarkdown(doc, fragments)` took old fragments and cached its tree by
document; no caller passed any, and the invalidation above lives only in the
editor's parser wrapper, so a tree built from them could be stale and stay
cached. It no longer takes them.

The Properties caret guard (`plugins/properties/caret-guard.ts`) found the
header's end with `\s*` after the dashes while `headerParts` took spaces and
tabs; once the two shared a grammar it uses `CLOSING_FENCE` as well
(`frontmatterBodyStart` also gates Fold All in `folding.ts`, which is right the
same way). Toggle Fold Properties' own scan (`frontmatterFold`, an exact `---`)
is the recorded Obsidian behaviour and is not this bug. The header patterns of
the word count, mentions and search (`---` or `...` then an optional `\r`)
accept no blanks after the fence at all; they differ from `headerParts` there
and are left as they are. Two more places read a header themselves and are left
alone, because neither can hide or lock text: `isClosed` in
`editor/literal-lines.ts` tests the last line of a node the parser made (every
closed `Frontmatter` node ends on a line its `\s*` pattern accepts), and
`frontmatterRange` in `gitGutter/peek.ts` only widens the git-gutter peek to the
header's lines, as a union with the tree's blocks (exact `---` or `...` within
2,000 lines, as before). A cost older than this change, found in review and out
of scope: with the guard active, a typing transaction reads the old and the new
document to the last line in an unclosed note (20,004 `Text.line()` calls for
one keystroke in a 10,002-line note); main does the same, and a closed note
stops at its closing line.

The vault index. A note such as `---\n# Heading\n[[Target]]` used to index as
one `Frontmatter` block, with no heading and no link, and a header closed by a
no-break space had no properties to `headerParts`. The indexer keeps a cached
note's metadata until its text changes, so `SNAPSHOT_VERSION` is now 5 (main has
4), and `snapshot-version.test.ts` has an unclosed note and a header closed by a
no-break space in its corpus: the old parser gives that corpus another digest,
so the next parser change of this kind cannot skip the bump.

Toggle Marp (`markdown/marp.ts`). A no-break space after a closing fence now
closes the header for `headerParts`, so the Marp helpers saw headers they did
not on main, and review found two outputs that were not main's. (1) The flag was
written over the line break before the fence: `MARP_LINE` ends in `\s*$`, so
when `marp:` is the last property its match took the `\n` after it and
`setMarpEnabled` wrote `marp: true---` on one line. On main that needed no
no-break space: `---\nmarp: false\n---\n` toggled to `---\nmarp: true---\n`, the
same bug, and a header whose closing fence was a later `---`, such as a slide
separator after a no-break-space fence, hid it, because the match then stopped
before a `---` line. `rewriteMarpLine` now replaces only `marp:` and its value
(the two groups of the match), so a line break, a `\r` or blank lines after the
flag stay where they are; main also dropped a `\r` and the blank lines after the
flag when a property followed it. (2) The flag was written inside a header
closed with `...` (`---\ntitle: a\n...\u00A0\n`) and `isMarpDocument` takes a
`...` header for no deck (Marp reads a `---` fence), so the deck stayed off
however often it was toggled; main prepended a `---` header only because it did
not see that closing line. Both helpers now go through `marpHeader`, a header
closed with `---`, so detection and editing agree: a header closed with `...` is
none to Marp and the flag goes into a `---` header of its own, as main did for
the no-break space. That is also a change for a plain `...` header, where main
wrote the flag into it and the deck stayed off. A header closed with `---` and a
no-break space is a Marp header (the flag is flipped in it, and the fence keeps
its own line, as main wrote when a slide separator came later); main prepended a
second header when no later `---` followed. Where a `...` and no-break space
header has a slide separator below it, main wrote the flag into the span from
the first `---` to the separator, which the parser had closed at the `...` line;
the toggle now adds a `---` header. Whether Marp for VS Code takes a no-break
space after `---` as the closing fence is not checked here.

First paint. The placeholder's completeness guard (`completeFrontmatter`) keeps
its logic; it gives `headerParts` one character past the probe, as above. The
first paint is CodeMirror's parse of the whole text, stopped after the first
10,000 characters at a block boundary; the read-ahead sees past that stop, so a
closing line beyond the band still makes the whole `Frontmatter` node, and keeps
its Properties at first paint. The old placeholder test fed `markdownParser` the
first 10,000 characters of the text and expected a `Frontmatter` node from it;
that text has no closing line and now parses as a rule and paragraphs, so the
test asserts the real first-paint tree instead and keeps a synthetic cut node
for the guard.

Not changed: Toggle Fold Properties (`plugins/properties/folding.ts`) keeps its
recorded Obsidian 1.15.0 scan (the exact-dash closer, `...` alone not folding);
its tests are untouched.

Tests: `test/unit/markdown/frontmatter-dialect.test.ts` (unclosed opener is a
rule and a heading, with and without a byte order mark; `---` and `...` closers;
BOM and CRLF; closers that are not whole lines; the parser and `headerParts`
agreeing on a list of closing lines, and a header that ends at a no-break-space
fence with a rule below it; the windowed scan's bounds for a closed header, an
unclosed note and a closing line of blanks; a closer around the 4 KB window edge
and 3,000 lines down; adding the closer far below an unclosed opener and
removing it; the characters read for an edit below an unclosed opener (the note,
once) and below a closed header (the header)),
`test/unit/markdown/frontmatter-incremental.test.ts` (CodeMirror's finished tree
against a fresh parse, for the three cases review found, each its own test, that
the blocks below the header are the old tree's own objects after an edit (closed
header and unclosed opener), and a seeded fuzz of 50 notes with 40 edits each:
undo, deletion at the end of the note, multi-line paste, edits across the first
parse's 3,000 characters, no-break-space fences, with the parse often left
partial; 2,000 edits in about 0.3 s; all but the reuse test fail on the earlier
fragment and seam rule, and the reuse test fails if the first-line rule drops
every fragment), plus three for the exception (deleting the text above a header,
an older fragment whose first block is a header under a newer one that starts
with a rule, and an edit below a closed header against one below an unclosed
opener: the header node is the old tree's own object in the first and a new one
in the second; the exception is mutated to "some fragment", "no offset test",
"always keep" and "always drop", and each is caught),
`plugins/properties/caret-guard.test.ts` (the guard, the parser and
`headerParts` on a list of closing lines; the no-break-space header),
`livePreview/frontmatter-placeholder.test.ts` (the first-paint tree, the
cut-node guard, no Properties block for an unclosed opener, the block index
after a closer is added or removed far below), `test/unit/marp/detect.test.ts`
(the Marp toggle with a no-break space after the fence, a `...` header with and
without a no-break space, detection and toggling agreeing on `...`, and the line
break kept before the fence, in LF and CRLF; the expected texts of the first two
are `origin/main`'s output, run against it), `test/unit/editor/snapshot.test.ts`
(a header longer than the probe gives no snapshot) and
`test/unit/vault/snapshot-version.test.ts`.

Known difference: the 64 KB probe (`FRONTMATTER_PROBE_MAX`) bounds what the
startup snapshot and the placeholder read, as on main, and nothing else does:
the parser, `headerParts` and the guard read a header of any length. For a valid
header longer than the probe (a 77 KB one, checked with `webviewSnapshot`) the
snapshot is the empty string before and after this change, because `headerParts`
finds no closer within the probe. For an unclosed opener it is the empty string
too: `rule()` in `snapshot-blocks.ts` declines a rule at offset 0. The editor
draws the note once it mounts, as before. An earlier version of this change
capped every reader of a header at 64 KiB; review showed that left Insert
Template, the Marp toggle, Properties edits, alias and merge, HTML export and
the property images without the header of a note longer than that, and that a
CRLF file's text and the editor's differ in length, so the cap was removed.

Verification: `pnpm check`. No browser, quality or VS Code suite was run.

Review follow-up. Toggle Marp again edits an ordinary `...` header in place,
matching main's output and retaining its indexed aliases and tags. Marp still
requires a dash closer for deck detection. Inserting the flag into an empty
header keeps the opener's line ending before the closer. A lone CR can now end
the fence for the parser, metadata and Properties guard, with the following
Markdown outside the header. Unit tests cover those cases and verify that a
body edit skips fence matching on a 4 MiB property value.

Follow-up verification in the sandbox. The four regressions failed their new
tests before the fixes and passed afterward. With a 4 MiB property value, a
body edit took a median 0.006 ms, against 0.929 ms before and 0.011 ms on
main. Root `pnpm check` passed formatting, lint and types, then exited 1 when
`tsx` could not open its IPC socket (EPERM). Using Node's `tsx` loader,
913 of 921 unit test files passed, including all frontmatter and Marp tests.
The eight failures were in subprocess and bridge tests. Contributions and
localization both passed through the loader.

Final review follow-up. Marp detection and Toggle Marp use the first
historically recognized delimiter after a non-ASCII-padded dot fence. A
later dash slide separator therefore redirects the deck and toggles its
existing flag to false. Flag lookup and edits stay within the first YAML
header.

The dialect's windowed lookahead, its block parser, `headerParts` and the
Properties caret guard recognize a lone CR, U+2028 and U+2029 immediately
before or after a closer. Even when the closer and the following heading
share one Lezer line, the heading starts at its source offset and the vault
retains the aliases and tags. Tests cover all combinations with LF, a later
rule, and closers straddling the 4 KiB lookahead boundary. There is no
remaining delimiter difference for the reported closing-fence cases. The
opening fence still requires LF or CRLF, as on main.

The line matcher checks the fourth character before applying the fence
regex and also checks for embedded separators on the initial scan. The caret
guard caches the body offset by immutable document and carries it forward
when every edit lies strictly after it. Edits touching the boundary rescan,
including insertion at EOF that turns a closer into ordinary text. A unit
test exercises an 8 MiB `---description` value. The median of 120 successive
body typing transactions with that value was 0.005 ms in this checkout.

Verification for the final review. Formatting, lint and type checking passed.
The sandbox denied the `tsx` test runner's IPC socket (`listen EPERM`) during
`pnpm check`. Running 19 affected Markdown test files directly with
`node --import tsx` passed all 182 tests. Contributions and localization
checks also passed through the loader.

Final verification of the branch (commit after the last Codex fixes):
`pnpm check` passed outside the sandbox (4,615 + 1,454 unit tests).
`pnpm test:browser`: Markdown 515 passed, PDF 250 passed. `pnpm test:quality`:
11 passed and the large-vault test passed. `pnpm test:vscode` (the change
runs in the extension host: the vault snapshot and the Marp redirect):
Markdown 32 passed, PDF 31 passed and 2 skipped.

Known behaviour changes against main, accepted. A confirming Codex review asked
only for flows a real user could meet that are worse than on main, and found:

- A template that starts with `---` and has a later `---` divider followed by
  a no-break space: that divider now closes the template's properties
  everywhere, so Insert Template inserts only what follows it. Main's
  template code did not take that line as a closer, but main's editor parser
  did; the two disagreeing is what this branch removes.
- The first vault open after the upgrade parses every note again (snapshot
  version 5), once.
- Exotic only: a fresh parse of a note with an 8 MiB fence-like property line
  takes about 0.8 ms instead of 0.1 ms; typing below it costs what it does on
  main.

## Vault Search view removed (2026-12-07)

The owner found the Explorer's **Vault Search** view (added 2026-11-21,
`cc9516ad`) useless beside VS Code's own search, and asked for it to be
checked first. Find in Files covers text, regex, match case, whole word and
folder or file-name searches (`path:`, `file:`), with live typing, match
highlights and replace. What only the view did: `tag:` over front-matter tag
lists (every note in the owner's vault keeps its tags there; the Tags view
lists a tag's notes), terms anywhere in one note, `-term` excluding notes,
`line:`, `block:`, `section:` and `task:` scopes, and rows grouped by note. A
`query` block still runs all of these, so only the pane goes.

Removed the window half (`search/view.ts`, `vault-search.ts`,
`results-tree.ts`, `view-ids.ts`, their test), its commands, menus, view and
context key, and the 15 zh-cn strings only it used. The manifest is back to
its form before the view (title "Search blocks"). `searchVault` again
requires the note holding the query (`source`), as before the view made it
optional. The plugin id and `lumiere.markdown.plugins.search.enabled` are
unchanged. READMEs, CAPABILITIES, PARITY, the manual test plan and the site
no longer describe the view.

The owner also asked for a search in the Tags panel. **Find Tag…**
(`lumiere.markdown.tags.find`: a search button on the view's title bar, and a
palette command) opens a quick pick of the vault's tags with their use
counts, most used first, narrowed by `fuzzyMatch` as the reader types (a
leading `#` is ignored); picking a tag runs the click's search
(`pickTaggedNote`). It is host-only, in the view's window half, and loads
nothing in the webview. `view.test.ts` covers the order, the narrowing,
excluded files and disposal.

Codex review (read-only) found, and this branch fixes: Find Tag… was offered
in the palette of a fresh window, where the Tags view half has not started
(it is a deferred window feature) and VS Code reports the command as not
found, so it is now offered only while a Lumiere editor is active, as the
view is shown; a vault with no tags opened an empty list, and now says so;
the zh-cn setting description, a PARITY row and a comment in
`search/limits.ts` still named the view; and Find in Files was said to search
the vault, where it searches the workspace. Dismissed, as the Tags view and a
click on its row behave the same: a loose note falls back to the workspace's
vault, and a pick still open when the plugin is turned off completes. Left as
a stated limit: the list holds the tags indexed when it opens.

Verification: `pnpm check` passed, including 4,566 Markdown unit tests.
`pnpm test:browser`: Markdown 515 passed, PDF 250 passed. `pnpm test:quality`:
11 passed and the large-vault test passed. `pnpm test:vscode`: Markdown 32
passed; PDF 29 passed, 2 skipped and 2 failed (the context-menu highlight
and Copy Link for Agents, whose clipboard read came back empty), both
passing on a rerun of their two specs. This branch changes nothing in the PDF
package. In an earlier full run, Markdown's three last specs failed after
`templates.spec.ts` reloaded the window (the palette never offered
**Reopen Editor With…**); they passed on a rerun of those specs and in the
next full run.
Not covered by any suite: VS Code reading the `data-vscode-context` stamped on
the modal dialog for its right-click menu; check it by hand (MANUAL_TEST_PLAN,
diagrams item 4).

A scoped Codex review of the follow-up commit found no change with no
lightbox open. One known difference, accepted: with the Inspect view open on a
diagram from an embedded note, Cursor Chat with Selection and Cursor Edit
Selection from the palette do nothing, where main sent the passage selected in
the note hidden behind the modal. Sending nothing matches what the view shows.

## Forward Links, formerly Outgoing Links (2026-12-07)

The owner asked to rename the Outgoing Links view to **Forward Links**, which
pairs with Backlinks. Only user-visible names changed: the view's title, the
plugin's manifest title and description, the `sortOrder` setting description,
the empty-state message ("Open a note to see its forward links."), the zh-cn
translations (正向链接, beside the existing 反向链接 for Backlinks; they said
出链 before), and the current docs (README, CAPABILITIES, MANUAL_TEST_PLAN,
PARITY, the plugin READMEs, ARCHITECTURE and the site).
PARITY and the plugin README keep a note that Obsidian calls it Outgoing links.

Deliberately kept: the plugin id `outgoingLinks`, its folder, the
`lumiere.markdown.plugins.outgoingLinks.enabled`,
`lumiere.markdown.outgoingLinks.sortOrder` and `.extraContext` settings, every
command, view and context-key ID (renaming them would break users' settings
and keybindings), the code identifiers and comments, DESIGN.md (its plugin
table's column is Obsidian's name for each feature), and the historical
records (changelogs, earlier phases here, `docs/checks`, `docs/plans`,
HANDOVER). The site's sidebar screenshots still show the old name until they
are retaken.

`views.test.ts` pins the new empty-state message; three test titles that named
the view were renamed. `pnpm check` passed.

Verification: `pnpm test:browser`: Markdown 515 passed, PDF 250 passed.
`pnpm test:quality`: 11 passed and the large-vault test passed.
`pnpm test:vscode`: Markdown 32 passed. The PDF half failed every test in one
run (a stuck VS Code instance); rerun alone it gave 30 passed, 2 skipped and
one clipboard failure (Copy Link for Agents), which passed when its spec was
run again. This change touches nothing in the PDF package.

A scoped Codex review found no id, key or command change. Two known
differences, accepted: the Settings editor still titles the setting
"Outgoing Links: Enabled", because VS Code builds that heading from the key
`lumiere.markdown.plugins.outgoingLinks.enabled`, which is kept so existing
settings keep working; and the site's sidebar screenshots still show the old
title until they are retaken.

## Marketplace categories (2026-12-07)

The owner asked for more Marketplace categories. The Marketplace accepts only
its fixed list, which has no Markdown, PDF or Editor category, so
`package.json` now lists Programming Languages (where Markdown extensions are
browsed) and AI (the agent features) beside Visualization and Other, and the
keywords gain `editor` and `wysiwyg`.

Verification: `pnpm check`.

## Editing-core audit fixes (fix/editing-core-audit; 2026-12-07)

A read-only audit of the editing core left leads; each was checked on the code
first. Item numbers are the audit's ("Editing core", and "Per-keystroke webview
work" for the last two). Every fix has a unit test that fails without it.

- 2, Toggle Fold Properties ignores a `...` closer: **skipped, Obsidian
  parity.** `frontmatterFold` folds from a first `---` line through the next
  exact `---` line because that is what Obsidian 1.15.0's fold service does
  (read in its shipped code; "Fold All, Unfold All and Toggle Fold Properties
  fold Properties", #787, above; PARITY.md "folding"). The record of the
  unclosed-frontmatter fix says the same. Not changed.
- 3, Add property / Add alias on invalid YAML only logged: **confirmed and
  fixed.** `createEditing` passed `setStatus` to `ctx.logger.warn`, so in
  Source mode, or with the sheet hidden, nothing showed (Live Preview shows
  the YAML error in the sheet, but not why the command did nothing), and the two
  English strings never went through `t()`. `PropertyEditing` now takes
  `refuseOnInvalidYaml(command)`; the webview sends the `invalidYaml`
  notification (an enum, not free text: the host owns the wording, as webviews
  are untrusted); the properties host, which now also injects `dialogs`, shows
  `t()` text through `dialogs.error`, with zh-cn translations in
  `l10n/zh-cn/markdown-host.json`. Tests: `invalid-yaml.test.ts` (the webview
  sends it, the log stays quiet) and `host.test.ts` (the host shows the text).
  Review follow-up: `add()` also refuses a note whose first line is an
  unclosed `---`, which since #1052 is a rule and not properties, so "invalid
  YAML" would be wrong there. It shows nothing and does nothing, as on main:
  `propertyChanges` (`createHeader`) deliberately adds no second header over a
  broken fence, which may be a header still being typed (pinned by
  `bom.test.ts`, "a note with a byte order mark and a broken fence gets no second
  header"), so adding one above is a change of that rule, not made here. Test in
  `invalid-yaml.test.ts`, with and without a byte order mark.
- 4, a render pass leaks when pre- or post-processing rejects, and one failing
  disposer skips the rest: **confirmed and fixed.** The rejected promise carried
  no pass, so nobody could dispose it. `render.into` now disposes the pass
  before the rejection reaches the caller (a cleanup error is logged, not
  thrown over the failure), `RenderPass.dispose` runs every disposer and
  rethrows the failure (an `AggregateError` for several), and the plugin's
  stop-time cleanup carries on past a failing pass. Tests: `pass.test.ts`,
  `webview.test.ts` (pre rejects, pre throws, post rejects, cleanup fails).
- 5, `renumberRuns` reads the run once per candidate line: **confirmed and
  fixed.** The runs already numbered are kept as found and a candidate is looked
  up in them by binary search, so one candidate in a 20,000-item run adds nothing
  per item (first version put every item of the run in a set; review caught that).
  Measured on a
  5,000-item run with 201 candidates (a paste): 1,005,000 `doc.line` reads and
  391 ms before, 5,000 reads and about 20 ms after. Tests in
  `test/unit/markdown/ordered-lists.test.ts` pin the read count, the same
  changes as the old per-candidate loop over every line of a mixed note, and
  that numbering one line of a 5,000-item run makes under 100 set additions.
- 6, YAML reparsed on every `docChanged` in `css-classes.ts`: **confirmed and
  fixed.** The classes field now keeps its value when the transaction leaves
  the closed header untouched (`keepsHeader` in `caret-guard.ts`, the guard's own
  rule, which the guard now shares: an edit at the header's exact end counts as
  touching it). A body keystroke used to cost one header parse (1.3 ms for a
  35-line header) and now costs none. Tests in
  `test/unit/properties/css-classes.test.ts` count header reads and cover edits
  inside, at the end of, closing and removing a header.
  The caret-guard part, checked: for a closed header it is already cheap on main
  (cached per document, body edits skipped: 0.011 ms/keystroke on a 20,000-line
  note). A note whose first line is an unclosed `---` still scans to its last line
  once per typing transaction (2.97 ms/keystroke at 20,000 lines); the unclosed-
  frontmatter record calls that older and out of scope, and it is not changed here.
- 9, Insert Footnote parses the whole note for one line: **skipped, does not
  hold.** `parseMarkdown(state.doc)` is cached per document, and
  `nextFootnoteNumber` (`footnotes(doc)`) already needs the whole note's
  definitions, so the heading check reuses that parse. Measured on a fresh
  20,000-line note: one `markdownParser.parse` call in all of `insertFootnote`
  (98 ms), none on a second call. The editor's finished tree is remembered in the
  same cache.
- 11, sync status set on every view update, and the find bar's "debounce" is a
  throttle: **the sync status confirmed and fixed; the find bar skipped.** Every
  update that found nothing to send called `status("")`, which set the
  `data-sync-status` attribute and the status line again; `ViewConnection.attach`
  now passes on a message only when it differs from the last one
  (`view-connection-status.test.ts`: 50 updates, one report, not 50). The find
  bar's `pendingCount ??= setTimeout` does fire 150 ms after the first keystroke
  of a burst, but that is the better behaviour for the user: the match count
  keeps up during a long burst of typing, where a true debounce would leave it
  stale until typing stops. The first version of this fix changed it and was
  reverted on review; find-panel.ts is as on main.
- 13, a task checkbox click does `doc.toString()` and `split`: **confirmed and
  fixed.** `taskEditInDoc` reads the one line from the `Text` (the host and
  post-process callers keep `taskEdit` on strings). Both check that the line is
  still the one drawn before they find its offset, so a stale click costs no sum
  over the lines above (the first version summed first; review caught that).
  Tests in `tasks.test.ts`: same results as `taskEdit`, a click on the widget
  never reads the whole document, and a stale click does no summing.
- `markdown/table-cell.ts` and `links/follow-caret.ts` reparse the whole note per
  command: **confirmed and fixed**, but with `parseMarkdown(doc)` and not
  `markdownTree(state)`, which the audit suggested. `markdownTree` can be a
  prefix tree of a large note still parsing, so a table or link past the prefix
  would be missed, and `src/markdown` may not import a plugin's API.
  `parseMarkdown` is cached per `Text` and holds the editor's tree as soon as it
  covers the whole note, so a command reads that, or parses once and shares it
  between the checks (a 20,000-line note parses in about 230 ms). `caretLinkAt`
  also parsed twice (link, then reference); it takes the tree and parses at most
  once. Tests: `test/unit/formatting/table-cell.test.ts`, `links.test.ts` (parse
  counts, including `registerCaretFollowing`'s `follow` with a remembered tree).
  Not covered: a table cell's Follow Link still parses the outer note's text once.
- `metadataField` in `markdown/metadata/state.ts`: **skipped, not dead.**
  `headingIndex` in the same file reads it and provides it. (`headingIndex` itself
  is imported only by `test/unit/ported/document-tree.test.ts`; the file looks
  like test-only code, left alone.)

Extension-host code changed: `plugins/properties/host.ts` (injects `dialogs`,
handles `invalidYaml`) and the properties protocol; `package.json` contributions
did not change, so `pnpm test:vscode` is worth a run for the host plugin graph.

Verification: the affected unit files (render, ordered-lists and smart-lists,
properties, css-classes, document, tasks, table-cell, links,
read-only-commands), each new test run against the unfixed source to see it fail;
`pnpm l10n --check` and `pnpm check`. `pnpm test:browser`, `test:quality` and
`test:vscode` were not run (the parent runs them).
### PDF audit (fix/pdf-audit)

| Item | Result |
| --- | --- |
| Host 1 | Fixed. Closing a panel releases its annotation listeners. |
| Host 2 | Fixed. Both readers retry engine startup and file reads after a transient failure. |
| Host 3 | Fixed. Create, change and save events respect exclusions when discovering notes. Changes and saves still refresh previously indexed notes. Added folders are scanned. Removing a folder evicts its entries and restores eligible backlinks under any enclosing root. Skipped exclusion checks on deletion because they left links to deleted notes. |
| Host 4 | Fixed. Expand All reveals branches and skips leaves. |
| Host 5 | Fixed. Unrelated panel reports preserve the outline picker's existing rows. |
| Host 7 | Partially fixed. The write check recognizes directory links and case aliases of configured workspace-relative paths. Skipped matching the workspace root or its ancestors because that blocked saves throughout workspaces under an ordinary directory such as `src`. |
| Host 8 | Fixed. The VS Code file adapter yields between SHA-256 slices. |
| Host 9 | Fixed for changed PDF bytes. A pending sidecar read holds back writes to its own hash only. The existing load and known-hash checks still apply. |
| Annotations 2 | Fixed. The region renderer receives the page rotation with the crop. |
| Annotations 4 | Fixed. A sidecar over the host's character limit reports a localized save failure before transmission. |
| Annotations 5 | Fixed by host 8. |
| Annotations 6 | Fixed. A ready, stable annotation list exports only owned marks and their dependent replies and popups. A changing or unavailable list uses the full engine export. |
| Webview 1 | Fixed. All boxes of one mark reuse a single layout read and character-bounds array. |
| Webview 3 | Bookmark and annotation rows share a page-number index per immutable page list. Known limitation for malformed PDFs with a repeated page object: an outline destination opens its last occurrence, whereas the previous lookup opened its first. |
| Webview 4 | Fixed. A text selection superseding a region clears it from the host even when text extraction fails. |
| PDF README | Fixed. The current tool count is checked against the MCP server's list. The earlier manual Cursor check is recorded separately. |

Initial audit verification on Linux: 20 affected PDF unit-test files passed with
`node --import tsx --test`. The audit also extends existing coverage for Expand All, rotated crop options and the MCP tool count.
`pnpm check` passed formatting, lint and typechecking, then stopped at the
unit-test runner because the sandbox denied the tsx IPC listener (`listen
EPERM`). The contributions and localization checks passed separately through
`node --import tsx`. Browser, quality and real VS Code suites are reserved
for the parent. Case-insensitive volume behavior and rotated image pixels
were not independently verified on this host. Extension-host code changed.
There are no package.json contribution changes.

The scoped review regressions were reproduced against the committed branch.
After the fixes, the protected-write and backlink plugin tests cover writable
PDFs under a matching workspace name or ancestor, reopening a PDF after
removing a nested root, eviction of a removed root's notes, and deletion
after a note becomes excluded. All 18 branch-modified PDF unit-test files
plus the backlink index and plugin lifetime tests passed with
`node --import tsx --test` on Linux.

Final review reproduced the stale backlink separately on save and on a
watcher change after the note's folder was excluded. Both regression tests
now verify that removing the link clears the open viewer and adding a link
to another page updates it. All 20 affected and related PDF unit-test files
passed with `node --import tsx --test`.
## Security and embeds audit (2026-12-07)

1. Fixed for Restricted Mode. The host refuses editor file targets outside the workspace folders and remote workspace targets. It confirms other editor links, including contained files. Trusted notes forward editor URLs as on main, preserving path case, sibling checkouts, SSH workspaces and standalone-note links.
2. Fixed. Editor and rendered-diff script policies authorize scripts by nonce. The editor retains the WebAssembly permission for inline PDF rendering.
3. Fixed for new trusted choices. Mermaid stores Allow by folder URI or standalone document URI. An existing global Allow applies across all folders and notes. Restricted Mode offers Allow and reads and writes the global choice as on main.
4. Fixed. Each render tree shares 256 slots across resolved note and base embeds. Flat image galleries use no slots. Reloads reuse the placeholder’s slot and disposal releases it. Depth and cycle checks still apply.
5. Fixed. Before inserting rendered HTML in Restricted Mode, the renderer filters remote media sources, individual source-set candidates, posters, SVG image references and individual inline style declarations that load remote URLs.
6. Skipped. The 4 MB note/base ceiling rejected short excerpts from large notes and small unsaved buffers. File size does not measure recursive fan-out, which item 4 bounds directly. Embeds and hover previews use the current document text as on main. The 200 MiB PDF ceiling also rejected single pages from legitimate scans. Inline PDFs use main’s shared fetch and document lifetime.
7. Fixed the test gap. A jsdom corpus checks the DOM produced by DOMPurify and insertion under both trust settings, including permitted application links.
8. Fixed for internal links. Primary and middle clicks on internal note links resolve from the compared side. External links follow the native webview opener as on main, including contributed HTTPS openers.

The preceding review reproduced six findings on the then-committed branch. After the fixes, all 93 affected Markdown unit test files passed with `node --import tsx --test`. The Markdown type checks, changed-file lint and formatting checks, and localization check passed. The PDF test uses a response advertising 201 MiB and a test renderer. Browser, quality and VS Code suites were not run for this follow-up.

Final confirming review against `origin/main`:

- Fixed the trusted Windows casing regression and the trusted sibling, SSH and standalone link regressions by applying editor target checks only in Restricted Mode. A contained editor file link in Restricted Mode can open after confirmation.
- Fixed HTTPS navigation in rendered diffs by letting the native click reach the webview opener. The internal-link message handler ignores external destinations.
- Fixed Mermaid Allow across trusted folders and standalone notes on upgrade, and restored Allow in Restricted Mode.
- Fixed mixed responsive images in Restricted Mode. Local candidates keep their descriptors, including when there is no fallback `src`.
- Known exotic cases: the 257th note or base embed in a render tree shows “Too many embeds”. Internal diff links longer than 8,192 characters exceed the panel message limit. External diff URLs now go directly to the native opener. Trusted editor paths containing `docs/../src` are forwarded as written by the trusted-link fix above.

Unit regressions for all five non-exotic findings failed on the pre-fix code and passed after the changes. Across 62 Markdown unit files, `node --import tsx --test` passed 406 tests. The sandbox blocked child-process output for the 13 additional cases in `protect-perf.test.ts` (EPERM). Each of those probes passed its output and timing assertions when launched directly. Affected Markdown type checks, changed-file lint and formatting, and localization passed. Browser, quality and VS Code suites were not run in this round.
## Markdown startup audit (2026-12-07)

Compared the production build with origin/main at `9790deab`. Items 1 and 2
were already on main.

| Item | Outcome |
| --- | --- |
| 3 | Fixed. Task offsets and section links use the fence, heading and block readers without YAML. Plain-note HTML omits Properties-only hints. The snapshot and hint selection share one read of the note. |
| 4 | Fixed. The plain note's 18 shared chunks become one `first-view.js`. Feature entry points keep their individual activation order. Both the production and unminified source-map builds fold and link. |
| 5 | Fixed. Native LF edits map offsets without copying or indexing the buffer. CRLF edits share one coordinate mapping per batch. Vault indexing reads the last edit after the debounce. |
| 6 | Fixed. The embeds plugin imports the Bases runtime on demand and checks that the target is still live before drawing. |
| 7 | Fixed. Tree-shaking the two lang-markdown exports used by the editor before splitting removes the eager autocomplete dependency while retaining the shared language facet for list commands. |
| 8 | Fixed. The Tags view looks up the vault on first display when initially hidden. |
| 9 | Fixed. Both builds reject YAML and markdown-it in the plain-note first view and autocomplete in the entry. The bundle report tracks total default plain-note hinted JavaScript with a production baseline. |

| Default plain note, production | origin/main | Audit branch |
| --- | ---: | ---: |
| Hinted JS files including entry | 36 | 16 |
| Raw bytes | 1,393,709 | 1,018,071 |
| Gzip bytes, compressed per file | 472,419 | 341,553 |
| Entry bytes | 723,548 | 691,720 |
| Local module read, parse and link, median of five | 31.7 ms | 24.3 ms |

Used the quality harness's five-sample median with a fresh Node VM context per
sample, reading and linking the built modules named by each host's preload
list. With all changes except the shared-chunk fold, the same probe measured
33 files, 1,018,074 bytes, 344,491 gzip bytes and 24.3 ms. Folding saves 17
requests with essentially the same local linking time. Chromium failed at
startup with sandbox EPERM, leaving browser paint and VS Code resource-loader
timings unverified. The parent owns the full browser, quality and native suites.

A note with frontmatter went from 36 files and 1,393,709 bytes to 20 files
and 1,317,103 bytes. On a 1,032,000-character LF buffer, constructing
SourceCoordinates and mapping one offset fell from 1.83 to 0.0095 ms (median
of five batches of 100). The native LF edit path now skips that read entirely.

Coverage includes both bundle modes, shared module identity and source maps,
forbidden inputs, task offsets and fragments, the HTML hints and snapshot read
count, LF/CRLF mapping, debounce reads and cancellation, lazy Bases mounting
and disposal, and Tags visibility. Extension-host code changed. Manifest
contributions did not.

Review of the branch against origin/main:

- Without hints for the Properties sheet, a plain note's paint phase waited
  for its chunks after first paint, holding back Smart Lists' Enter. Fixed:
  such a note turns the sheet on in the "all" phase (`phaseSettings`).
- With the Tags view hidden, Find Tag could be the first lookup of the
  workspace vault and report no tags. Fixed: it waits for the index when the
  vault has no tags yet.
- Opening a search match far down a note reads the note once more to decide
  the hints (about 5 ms for 7.7 million characters). Left as is.

Verification: `pnpm check`. Both builds linked all 841 Markdown webview
modules, and the 50 Smart Lists command cases passed bundled with the
lang-markdown build plugin.
## Footnotes in CRLF notes (2026-12-07)

A note with CRLF line breaks had no footnotes in the vault index: `Read [^a].`,
a blank line and `[^a]: body` gave no definition and no reference, where the LF
copy gave one of each. The vault worker hands `metadata()` the file's own text,
which split it at `\n` only, so every line kept its `\r`; the definition
matcher (`footnote-definitions.ts`) ends at `$` without the `m` flag and failed
on it, and with no definition no reference was numbered. The same `\r` reached
the rest of the parse: a table's delimiter row `|---|---|\r` is no delimiter
row, so the table was a paragraph; block, heading, section and list-item ranges
ended after the `\r`; and a block's text kept it. Links, tags, heading labels
and frontmatter already matched the LF copy.

`metadata()` given a string with a CRLF now reads its LF text and moves every
offset back into the file's own (`source-offsets.ts`): positions, heading
`from`/`to`/`end`/`scope`, block ranges, and footnote ranges, references,
segments and the reference map (through `mapFootnotes`, so each footnote stays
one object). A line's end maps to before its `\r`, so ranges end where the LF
copy's do; lines and columns do not change. A lone `\r` stays text, as before
(lines end at `\n` only, as in the frontmatter grammar), and so does one just
before a CRLF: the LF text is extracted directly, not passed through
`metadata()` again, which would take that `\r` and the next line break for
another CRLF. A link that spans lines keeps the file's line break in its
`original`, as on main. An LF note and the
editor's `Text` take the old path unchanged. `SNAPSHOT_VERSION` is 6, and its
corpus gains a CRLF note, so cached notes are parsed again.

The editor needs nothing: its `Text` is split at `\r\n` as well
(`shared/document/wire.ts`), so Live Preview's footnotes and Insert Footnote
read LF text, and the document session writes inserted line breaks in the
document's own `eol`.

Tests (`test/unit/metadata/crlf.test.ts`) compare the whole metadata of a CRLF
note with its LF copy's, moved to CRLF offsets by an independent count: one for
footnotes (a single-line definition, a multiline one with continuation lines
across a blank line, an inline footnote and the references), one for headings,
sections, a table, blocks, tags, links and frontmatter links, a note mixing
CRLF and LF, the offset map itself with a lone `\r`, and a `\r` before a CRLF
with a link across lines. A scoped Codex review found those last two; both are
fixed.
## Block IDs in CRLF notes (2026-12-07)

Picking a block without an ID after `[[Note#^` gives it one, at a place the
suggestion carries (`blockId.at`, with the text before it as `before`). That
place came from the note's file text (`vaults.text`, CRLF intact), but both
its users take editor offsets, where a CRLF line break counts once:
`hostDocuments.apply` maps editor offsets onto the file's line breaks, and a
block of the note being edited is given its ID in the editor's own state. In a
CRLF note the ID in another note landed one character late per line above the
block, and for this note the `before` check failed, so no link was inserted
and the user was told the block had changed.

The offsets now become the editor's where the suggestion is made
(`noteBlockCandidates`, through `SourceCoordinates`), and the host compares
`before` with the editor's text of the note. The protocol says so. Every other
caller of `hostDocuments.apply` already passed editor offsets (templates, Marp,
tasks, heading rename, image download, embeds, section drag, the document
session).

Tests: `note-blocks.test.ts` checks that a CRLF note's picked block comes with
the same `at` and `before` as its LF copy's, and `block-id-notice.test.ts` that
the host writes that ID in a CRLF note at the editor offset it was given. Both
failed before the change.

A scoped Codex review found three more, each fixed with a test in
`note-blocks.test.ts`:

- The block holding the caret is left out of `[[^^`, by its range against the
  editor's caret; the range was in file offsets, so in a CRLF note the block
  being typed in was offered, and picking it now worked and linked the
  paragraph to itself. The range is in editor offsets too.
- A paragraph's existing `^id` was missed when its line ended in `\r` (until
  the CRLF metadata fix, section ends include it), so the block got a second
  ID now that the write succeeds. `ID_AT_END` allows the `\r`.
- Metadata can lag the text it is read with. A block whose ID place is past
  the end of the text was clamped to the end by the editor-offset mapping and
  would have put its ID on the last block; such a block is no longer offered
  (on main its write failed the `before` check).

Verification: `pnpm check` passed. `pnpm test:browser`: Markdown 515 passed,
PDF 250 passed. `pnpm test:quality`: 11 passed and the large-vault test
passed. `pnpm test:vscode`: Markdown 32 passed; PDF 31 passed, 2 skipped.
## Vault and link performance audit (2026-12-07, `perf/vault-audit`)

Eight leads from the vault and links audit (item numbers are the audit's),
each confirmed on a synthetic vault before it was changed. The correctness
items of the same audit (1, 2, 4, 5, 6, 7 and the ordering half of 3) are on
`fix/vault-links-bugs` and are not touched here.

The synthetic vault has 10,000 notes in 100 folders: frontmatter with tags, an
alias in one note in five, 8 wikilinks (some to notes that do not exist), 12
paragraphs with blocks and inline tags. It is indexed with the real parser
into a `MemoryVaultIndex`. A typing pause is `setMetadata` of one note with
new positions and the same links, tags, aliases and properties, then
`notifyResolved`, which is what the overlay re-index does. Numbers are CPU
milliseconds from two back-to-back runs of the same script on `origin/main`
and on this branch; the machine was shared (load average 40 to 57 on 32
cores), so read them as ratios, not absolutes.

| Item                                                                                          | Before (two runs)                               | After (two runs)                                              |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| 3 Unlinked mentions expanded, one pause, typing in the active note                            | 3,850 to 4,370 ms, 9,996 notes read and parsed  | 12 to 20 ms, 0 notes read                                     |
| 3 the same, typing in another note                                                            | 3,040 to 4,550 ms, 9,996 reads                  | 7 to 18 ms, 1 read                                            |
| 8 `knownNoteKeys`, per panel per pause                                                        | 15 to 16 ms                                     | 0.00 ms (one answer per index while no name or alias changes) |
| 8 graph rebuild per scheduled publish                                                         | 840 ms                                          | 0 ms (skipped; 2 ms when the loop is noisy)                   |
| 8 tags tree rebuild                                                                           | 65 to 97 ms                                     | 0.0 to 0.1 ms                                                 |
| 9 `pointAt`, 2,000 edits in a 143 KB note                                                     | 63 to 65 ms                                     | 0.4 to 1.1 ms                                                 |
| 10 `backlinks(target)`                                                                        | 0.4 to 1.5 ms                                   | 0.00 to 0.01 ms                                               |
| 10 folder rename planning, 1,000 files / 100 files                                            | 230 to 250 ms / 24 ms                           | 1.3 to 9 ms / 0.3 to 0.4 ms                                   |
| 12 quick switcher per keystroke (empty query)                                                 | 27 to 38 ms (16 to 18 ms)                       | 13 to 22 ms (3 to 10 ms)                                      |
| 13 `[[^^` heap kept after the first query, 1 panel / 3 panels (forced GC, fresh process each) | +49 MB / +147 MB; first queries 270 ms / 790 ms | +49 MB / +49 MB; 265 ms / 275 ms                              |
| 11 `files().find(uri)` per suggest query                                                      | 0.10 to 0.25 ms                                 | skipped                                                       |

What changed, by item:

- **8** (`vault/resolved` fires after every pause with no change summary):
  confirmed. `VaultIndex.versions` holds six counters, `files`, `paths`,
  `links`, `aliases`, `tags` and `properties`, each raised only when the data
  behind it differs, by content comparison where the index writes it
  (`MemoryVaultIndex`, `LinkMaps`); `configure` raises `links` always, since
  the graph resolves links itself. `versionStamp` (`src/shared`) turns the
  counters a reader uses into one string; an index without counters (a test
  double) always counts as changed. The readers: `knownNoteKeys` (memoised per
  index on `paths` and `aliases`), the tags tree (`update` returns whether it
  rebuilt, and the view refreshes only then), the graph session (a vault
  event schedules a drawing that is skipped when `files`, `paths`, `links`
  and `properties` match what the panel shows; a setting change forces its
  drawing; `ready`, a view change, a click on a node and a panel becoming
  visible publish directly and never pass through the skip; a view change
  and a click also clear the record), and the quick switcher (candidates kept on
  `files`, `aliases` and `links`). The index's own cost per `setMetadata` rose
  from 37 to about 70 microseconds for a note with 12 links and a property
  block (the comparisons), at most about 20 times a second while typing.
- **3** (performance half): confirmed; `UnlinkedCache` keeps each note's
  lines, valid while the note's `VaultIndex.revision` is the one taken before
  its text was read and the names and context setting are the same (see the
  follow-up below for why the revision, not time and size). A typing pause in
  the active note reads nothing and one in another note reads that note. The
  lines are identical to a cold scan (unit test), also for an unsaved edit
  scanned before the index parsed it and then undone.
  Not done: Linked mentions reads each linking note on every refresh too (a
  hub note with hundreds of backlinks); it was not on the list.
- **9**: confirmed only for notes with thousands of rewritten links (0.8 ms
  at 200 edits). `pointLocator` lists line starts once and answers by binary
  search; a test compares it with the old computation at every offset of
  several texts (CRLF, trailing breaks, past the end).
- **10**: confirmed for folder renames. `LinkMaps` keeps an inverted
  `incoming` map next to `resolved`; `backlinks` reads it and sorts as before
  (a test compares it with inverting `resolvedLinks` through creates,
  renames, deletes, edits and `configure`).
- **11**: skipped. `files().find(uri)` costs 0.1 to 0.25 ms in a 10,000-note
  vault, against 11 to 21 ms to rank the same query; `search/query.ts` runs
  it once per search, before a whole-vault read. A `pathOf(uri)` on the index
  would need its own map kept through every file change for no visible gain.
- **12**: confirmed; about half of a keystroke's cost was building the
  candidates. They are kept per index while `files`, `aliases` and `links`
  stand still, and the unsupported-files option is part of the key. The fuzzy
  match over every candidate remains per keystroke.
- **13**: confirmed. Each panel's `SuggestionIndex` kept its own copy. The
  blocks are one `BlockStore` per vault index (`WeakMap`), valid while the
  note's metadata, time and size are those it was read with and dropped on
  each change event for the note, as each panel's own copy was. The store
  holds each note once (about 5 KB a note, 49 MB for 10,000), and drops notes
  that left the vault. It first had a cap of 20,000 notes; the review below
  removed it, because it made a larger vault lose blocks that main offered.
  A panel that asked before another read the blocks sees them on its next
  query (the store has a version the panel's groups follow).

Tests, each failing without its change: `test/unit/vault/versions.test.ts`
(which counter rises for which change, and that typing raises none),
`backlinks-index.test.ts` (1,000 `backlinks` calls over 20,000 notes in under
100 ms; the old scan took 447 ms), `test/unit/graph/unchanged.test.ts` (an
unchanged vault event sends nothing; a link, a property or a file draws once,
and the drawing equals a forced full one; a setting change draws),
`test/unit/backlinks/unlinked-cache.test.ts` (no reads after a pause in the
active note; one read for a changed note; every note when the names or the
context setting change; lines equal a cold view's through a run of edits),
`test/unit/quickSwitcher/candidates-cache.test.ts` (candidates listed once;
results equal a fresh index's after file, alias, link and time changes),
`test/unit/links/unresolved.test.ts` (known keys made once, equal to a fresh
list after each kind of change), `test/unit/tags/view.test.ts` (rebuilt only
on a tag, file or option change; equal to a fresh tree),
`test/unit/linkUpdates/point-locator.test.ts` and
`test/unit/suggest/block-store.test.ts`.

Follow-up after a Codex review of this branch (five findings, each confirmed
on the code with a test that failed before its fix):

1. The shared `[[^^` store reached the text editor's provider. It has no way
   to read notes and offers only blocks that have an id; with the store it
   offered a paragraph another panel had read and inserted an id that is
   never written into the note. `SuggestionIndex` now uses the store only
   when it can read notes. Test: a provider with no reader offers what it
   did before a panel read the vault.
2. The 20,000-note cap counted attachments (20,050 images sorted before the
   notes left no room for any note) and cut off notes of a large vault that
   main offered. Reconsidered: a query for `[[^^` ranks the blocks of every
   note at once, so an eviction policy below the vault's size must drop
   results; what is bounded is one copy per vault (the sharing is the memory
   win: 3 panels on 10,000 notes keep +49 MB, was +147 MB) and notes that
   left the vault are dropped when the store outgrows the vault's notes.
   Tests: 20,050 attachments before 20,050 notes, every note read and
   offered; the store drops notes that left while no panel looked.
3. Unlinked mentions: size and time cannot tell an external edit that keeps
   both (the watcher reports it, and the index sees no new stats), and an
   unsaved mention scanned before the index parsed it, then undone, kept the
   old metadata object, so a row for text that no longer exists stayed. The
   cache is now keyed on `VaultIndex.revision(path)`, new, taken before the
   text is read: it rises on every file event for the note, when an open
   document changes (the indexer calls `touch` ahead of the debounce) and
   when its editor closes, and not on a parse. A scan reads text newer than
   its revision at worst, and then the next revision is higher, so it never
   keeps a text for a later one. Tests: same-stats external edit; scan,
   undo and scan again; the indexer raises the revision before parsing; the
   index's rules.
4. Graph: `Bee.md` and `bee.md` with a link `[[BEE]]`. A file with a new
   time is registered again and the index takes the last one registered for
   a name that matches neither exactly, so saving `Bee.md` moves the edge to
   it with no path, link or property changing. The graph resolves links as
   the files stand, so `files` is now in its stamp too. A typing pause moves
   no `files`. Test: the edge follows the save, and equals a full drawing.
5. `setMetadata` compared both copies of the frontmatter through `JSON.stringify`
   on every update. The parse queue now gives the index the unsaved text a
   note was parsed from, and the index keeps the header text of each such
   (open) note: while the next unsaved text still begins with it, the
   properties are known to be the same, by one native prefix comparison
   instead of reading the values. A header whose closing line does not end in
   a line feed (`---` at the end of the text, which a typed `x` turns into a
   non-fence) is compared by values; so is the first pause after a note
   opened, and any update from the file, which forgets the header. A first
   attempt put a hash of the header in the parser's output; it was dropped
   because it changes the output the snapshot version pins, which makes every
   user's cached vault parse again once, and because hashing on the main
   thread costs as much as the comparison it replaces. Per `setMetadata`,
   typing below a header, by values before and by prefix now: 9 to 15 vs 2 to
   6 microseconds (1 KiB header), 500 vs 50 to 100 (112 KiB), 10,700 to 11,000
   vs 430 for the comparison (1.2 MiB, 30,000 keys; the rest of the update is
   about 0.95 ms on this note and is main's own). Test: a frontmatter that
   throws when read is never read while the header is a prefix, and the
   counter follows an edit of the header, the header going, the closing-line
   case and an update from the file.

Not changed, and why: the suggest `[[` groups are still cleared on every
change, because the token being typed is itself indexed (BH-041) and moves
`links` on most keystrokes; `outgoingLinks`, `resources` and `search` follow
`vault/resolved` too but their work is bounded by one note or by a one-second
delay.

For the merge with `fix/vault-links-bugs`: expect textual conflicts in
`backlinks/tree.ts` (its `epoch` and the unreadable-note handling sit around
the line this change replaces with `mentionsIn`; keep both: its checks go
around the `await this.vaults.text(file.uri)` inside `mentionsIn`) and in
`suggest/sources.ts` (`prepareVaultBlocks`, where it adds a `catch` to
`prepareBlocks`). `quickSwitcher/ranking.ts` and `linkUpdates` are separate
hunks.

Verification: the units named above, `pnpm typecheck`, ESLint and Prettier on
the changed files, and the benchmark script (kept outside the repository)
against `origin/main` and this branch. `pnpm check` ran once at the end.
`pnpm test:browser`, `test:quality` and `test:vscode` were not run, as asked.
## Per-keystroke audit (2026-12-07)

Measured against `origin/main` with the same 1.03 MB note (35,048 lines,
3,901 headings, 1,950 definitions and 1,950 embeds). Run
`node --import tsx scripts/measure-keystroke.ts 1950` in the Markdown package.
Times are lower quartiles in milliseconds, with five warm-ups and 40 edits at
different positions. Gutter runs query 80 lines. The host probe times 60
pushes and subtracts the fake workbench's edit time. These are CPU-side
measurements. They exclude painting and real extension-host IPC.

| Item | Result on the large note |
| --- | --- |
| Webview 1, footnotes | Fixed. For Enter beside a reference, transaction plus registry/key work fell from 2.32 + 26.67 ms to 5.41 + 0.24 ms. Enter in marker-free prose fell from 2.31 + 26.75 ms to 3.06 + <0.01 ms. Read changed blocks and renumber references, including formerly unresolved labels. Carry the render key when only positions move. Partial trees and continuations straddling the changed region keep the full extraction fallback. |
| Webview 2, embeds/images | Fixed. Off-screen drawing after Enter in prose fell from 14.59 to 1.27 ms. After plain typing it fell from 6.81 to 1.45 ms. Built-in embeds opt in to moving their drawing across edits. Changed blocks and both caret scopes redraw. |
| Webview 4, fold gutter | Fixed. A plain edit under the note-wide title took 1.41 → 0.11 ms for the top gutter, 0.12 → 0.11 ms in the middle. Long section boundaries can survive edits away from headings. |
| Webview 5, sticky scroll | Fixed repeated scope mapping. A plain edit with the heading index took 2.99 → 1.63 ms (tree alone 1.03 → 1.14 ms). Skipped a separate scroll-frame index. Six probes over all headings took 0.15 ms before and after. |
| Webview 7, pending Properties sheet | Fixed. Checking for a header after a body edit took 0.550 → 0.00052 ms (100 edits, DOM work excluded). The empty sheet needs only header presence and its empty row source. |
| Editing 7, pushed edits | Fixed. Session work on a matching LF push fell from 2.86 to 0.64 ms. Verify the host string before reusing the prepared text. Other host text and line endings use the normal conversion. |
| Editing 8, open-panel undo | Confirmed retention, skipped trimming. In both versions 1,000 pushes left 1,000 transport revisions available for catch-up from revision zero. In a fake native stack, 100 grouped undos reached the original text and 100 redos restored all 1,000 steps. The host exposes no oldest reachable undo checkpoint, and a sent revision does not acknowledge panel receipt. The existing code drops redo on a new edit. |
| Editing 10, fold caches | Fixed the costly invalidation with webview 4. A title spanning the whole note now survives Enter in body text (top gutter 1.56 → 0.10 ms). A heading in either changed region invalidates the boundary. Short sections and indent folds keep their per-document caches. |

Unit coverage compares incremental footnotes and embed drawings with fresh
results, checks late definition resolution and numbering, exercises distant
fold boundaries, counts sticky heading mappings, checks the pending sheet
through a body edit and new YAML, and covers matching, mismatching and mixed
line endings at the host. The affected files were run directly with
`node --import tsx --test` after the sandbox refused the tsx CLI's IPC listener.
Formatting, lint and typechecking passed. `pnpm check` then stopped at the
tsx IPC restriction. Running the unit files directly passed 921 of 929
files, including the affected tests. The eight failures were the root
repository checks, Markdown diff protection, native blame, Git inline and
layer checks, and PDF bridge server, discovery file and discovery sweep.
These files exercise subprocess pipes or local listeners restricted by the
sandbox. The contributions and localization checks passed directly with Node.
Extension-host code changed. Manifest contributions did not. Browser,
quality and real VS Code verification are reserved for the parent.
## Agent handoffs and Git refresh audit (2026-12-07)

1. Confirmed and fixed the Markdown bridge command dropping its return value.
   The command test reads the selection through the registered handler. Both
   API references document a call without arguments and the PDF fallback.
2. Skipped repeated Codex attachments for Send IDE Context in Markdown and PDF.
   The add-file command targets the current composer and gives no thread ID or
   attachment acknowledgement. A delayed repeat can attach context to the next
   draft. Both senders stop on success and keep main's single 10 ms retry on
   rejection. Markdown reports the clipboard fallback if that retry fails.
3. Fixed service reads after plugin shutdown in the Markdown IDE context,
   bridge and Cursor commands. A send disposed during agent discovery leaves
   the clipboard alone and never opens Claude. Cursor Edit keeps the existing
   Chat fallback notice when the native mirror fails.
4. Copy and Send IDE Context retry a stale selection once. A second stale
   capture surfaces the error and leaves the clipboard alone.
5. Rendered Git diffs coalesce edits over 250 ms, update during continuous
   typing, and render the final edit. Reads are serialized per panel.
6. Confirmed and fixed superseded Git blame processes and repeated commit-body
   reads. The panel cancels the RPC on invalidation. The Git runner stops the
   child, and a bounded 128-entry cache stores successful body reads by commit.
   Tests cover caret invalidation, cancelling a child, and three Git calls for
   two lines from one commit (previously four). Dirty snapshots still use stdin.

The initial audit passed formatting, lint, type checking, contributions and
localization checks. Its sandbox blocked the tsx IPC socket and ten real-Git
fixture setups.

The follow-up reproduced all six review findings with unit tests. After the
fixes, 237 affected tests passed with `node --import tsx --test --test-isolation=none`,
including the 31-edit sustained typing test, both products' single successful
attachment, and the 10 ms fallback notice. Type checking and lint on the
changed TypeScript files passed. Live Cursor, Codex and VS Code sessions were
not exercised in this review.

The final confirming review retained the selection retry and the 250 ms diff
refresh window. Four regression tests failed before the fixes. All 73 tests in
the Markdown `ideContext` and `gitDiffEditor` unit directories then passed with
`node --import tsx --test --test-isolation=none`.

- **Fixed (item 4).** If a stale capture retries and finds only a caret, both
  Copy and Send propagate the original `StaleSelection` before writing the
  clipboard or opening an agent.
- **Fixed (item 5).** An edit or undo during a pending Git read invalidates
  that refresh. When the read completes, the panel rereads both sides
  immediately and paints only the current comparison.
- **Fixed (item 3, exotic).** If the plugin stops while the target picker is
  open, Send cancels delivery when the picker returns. The clipboard write
  precedes the picker.
- **Known (item 6, exotic, unverified at runtime).** Changing a `git replace`
  ref for a cached commit may leave blame showing the previous body. The cache
  uses the commit ID, which stays the same when its replacement changes.
## Vault and link correctness fixes from the audit (2026-12-07)

Branch `fix/vault-links-bugs`. The numbers follow the original audit.

1. Partial paths find dotted note names such as `daily/2024.01.05` after all
   of main's file, suffix and configured folder-note lookups.
2. Renamed paths a wikilink cannot spell (containing `#`, `|`, `]]` or ending
   in `]`) use Markdown destinations in the configured link format. Aliases,
   table cells, PDF embed parameters and property quoting are preserved.
   **Skipped part of item 2:** forcing Markdown for interior `^` and `[[`.
   Main parses and resolves these names as wikilinks. Converting them lost
   nested destinations and PDF embed settings.
3. Backlinks discards stale lookups and scans after refresh or close. Unlinked
   mentions continues scanning other notes after a read fails.
4. Quick Switcher, suggestions, both Unlinked mentions views and templates
   recognize Markdown extensions case-insensitively. Quick Switcher and link
   suggestions retain the long extension for search and disambiguation.
   The switcher matches pasted note paths including their extensions. Create
   preserves dotted basenames and distinguishes explicitly typed paths.
5. An unreadable note no longer rejects a vault-wide block query and a later
   query can retry it.
6. The graph reads the index's partial flag. The listing can stop before
   visiting every folder even with very few indexed notes. Complete listings
   can contain many attachments.
7. Removing one case-variant file preserves case-insensitive lookup of its sibling.

**Skipped part of item 2 (YAML code spans and Markdown property indexing).**
The branch rewrite joined a folded property's closing fence to its value when a
Markdown label wrapped across lines. It also redirected a neighboring
`proj/Plan.md` property link when the root `Plan.md` was renamed. Restored
`origin/main`'s frontmatter indexing and YAML edits. Property wikilinks follow
main's rewrite rules, including inside backticks. A Markdown link in a
property, including one produced by conversion, is outside the rename index.

**Shortest link format.** Renames use main's spelling for existing Markdown
links. A duplicate name keeps the vault path, so a link to `proj/Plan.md`
still names that file after its source moves into `archive/`. A unique name
gets the basename, including on a later rename of a converted link. As on main,
that bare destination can miss a nested file outside the source folder.
Converting a wikilink still writes a reachable Markdown destination.

**Known exotic cases.** Sibling templates named `Weekly.md` and
`Weekly.markdown` both appear as `Weekly` in the template picker. The
review also found that rewriting a Markdown label containing a YAML-encoded
newline could turn it into a literal backslash and `n`. Restoring main's
property indexing removes that rewrite.

All five non-exotic regression tests failed on the committed branch before the
changes. Afterward, 473 affected unit tests passed from `packages/markdown`
with `node --import tsx --test --test-isolation=none`.
## PDF annotation edits across panes and windows (2026-12-07)

- Fixed audit item 1 (A and B) and the duplicate merge ownership in items 9–10.
  The viewer sends numbered upserts and deletions by annotation ID. A transfer
  includes edited marks and the ancestors needed to resolve their refs. A
  version 1 file needs a full converted transfer on its first save.
- Fixed item 3. The host applies operations to the current file, compares the
  original text under a per-file lock and retries conflicts. The successful
  reply to the sender carries the same set as the peer notice. A failed edit
  stays available to Retry. The bookmark store is outside this change.
- The 26 scenarios below exercise real store sessions and host stores. Main
  was measured before the edits on `24663e4e`, whose PDF tree matches
  `origin/main` (`63e0ae2d`). Main has no save acknowledgement protocol.
  The branch exercises the corresponding numbered response, and checks the
  actual count of edits awaiting acknowledgement. Row 14 needs no viewer
  acknowledgement on the branch.

| Row | Scenario | Main | Branch |
| --- | --- | --- | --- |
| 1 | A. Peer deletes the first pane’s mark | Fail | Pass |
| 2 | B. Peer edits the first pane’s note | Fail | Pass |
| 3 | Concurrent creates, own save first | Pass | Pass |
| 4 | Concurrent creates, peer save first | Fail | Pass |
| 5 | Peer set delivered before held acknowledgement | Fail | Pass |
| 6 | Write fails, then Retry succeeds | No acknowledgement | Pass |
| 7 | Acknowledgement for the wrong load or hash | No acknowledgement | Pass |
| 8 | Both panes change the same note, then edit again | Fail | Pass |
| 9 | Delete while a peer adds another mark | Fail | Pass |
| 10 | Slow write with three later saves | Fail | Pass |
| 11 | Slow write with sixteen later saves | Fail | Pass |
| 12 | Missed peer update after engine export failure | Fail | Pass |
| 13 | Dropped peer notice followed by another save | Fail | Pass |
| 14 | Seventeen peer updates without show acknowledgements | Fail | Pass |
| 15 | Local deletion while peer import is pending | Fail | Pass |
| 16 | Failed import of an edited mark loaded from disk | Fail | Pass |
| 17 | Failed import of an edited mark made by this pane | Pass | Pass |
| 18 | Engine refuses to delete a peer-deleted mark | Pass | Pass |
| 19 | Three panes delete, edit and delete one mark | Fail | Pass |
| 20 | Failed save followed by deletion during import | Pass | Pass |
| 21 | Peer adds and deletes while engine refuses deletion | Pass | Pass |
| 22 | Version 1 file migrates, then a mark is deleted | Pass | Pass |
| 23 | Sixty-five failed saves receive individual answers | No acknowledgement | Pass |
| 24 | Refused and storeless saves receive answers | No acknowledgement | Pass |
| 25 | One answer per successful save | No acknowledgement | Pass |
| 26 | Writer closes before its queued save runs | Pass | Pass |

Additional unit tests force a second window’s commit between read and
replacement, race two writers on an actual local file, and check that a stale
delete preserves the winning file. The protocol tests cover malformed fields,
and the harness emits the engine deletion callback during reconciliation.

Virtual providers depend on the provider enforcing no-overwrite rename.
Extension-host code changed. There are no contribution changes. Browser,
quality and real VS Code suites are reserved for the parent.

Before the scoped review, 154 affected PDF unit tests passed with
`node --import tsx --test --test-isolation=none`, including all 26 harness
rows with no TODOs. `pnpm check` passed formatting, lint and typechecking,
then exited at the test launcher because the sandbox denied its IPC socket
(`listen EPERM`). The request to run it outside the sandbox was rejected.
The contributions and localization check scripts passed with
`node --import tsx`. The final changed TypeScript files also passed lint and
the PDF package typecheck. The full repository unit suite remains unverified.

The scoped review found four regressions against main. All four were fixed.
The original audit items listed above still ship.

- Local and virtual writers record the host, PID, timestamp and a unique owner
  directory in the lock. A later save recovers a dead local owner's lock, an
  expired one-minute lease, or an aged empty lock from the earlier writer.
  Publishing and deleting the sidecar both use a rename through the owner's
  directory, so a writer resuming after takeover cannot change the winner's file.
- The locked read decodes UTF-8 with the same BOM handling as the initial read.
- A successful import followed by a failed opening export keeps the imported
  ref-to-ID mapping. Retry and the next edit can export again, including when
  the first edit deletes a restored mark.
- Undo during deletion or confirmation keeps its previous comparison baseline
  until its save records the restored mark. Tests hold each export in turn
  and check the resulting sidecar.
- Removed the virtual provider's delete of a temp path already consumed by
  rename. The backlinks fixture allows the writer dependency in its own module
  map, preserving the loader's strict dependency checks.

After the fixes, all 273 affected PDF unit tests passed with
`node --import tsx --test --test-isolation=none`. The run included local
filesystem tests, a virtual-provider fixture, the two-pane harness and the
backlinks plugin tests. The PDF package typecheck and changed-file ESLint
checks passed.

The final confirming review reproduced all three regressions in the two-pane
unit harness before the fixes. All original audit items still ship.

- **Failed first save — fixed.** While a save for the same PDF hash awaits its
  answer, the pane queues subsequent changes. After a failure, the next batch
  includes the failed edits. The test holds the first write, draws a second
  highlight, fails the write and checks that the second write stores both.
  Changes waiting for that answer are still in the pane until sent to the host.
- **Deletion during the opening export — fixed.** The pane records the file ID
  from the import result before starting the export. The test deletes the
  restored mark while the export is held and checks the sidecar is gone.
- **Repeated exports — fixed.** The pane compares the host's confirmation
  with the entries from its save export. A matching confirmation with no
  intervening host revision takes no further export. The stamp-and-note test
  counted three engine exports before the fix and one after. The Undo tests
  still hold each reconciliation export when the host returns a peer mark.
- **Stray `.DS_Store` in an abandoned lock (exotic) — fixed.** A one-line
  change lets recursive cleanup remove stray entries alongside stale owners.
  The final empty-directory removal preserves any newly acquired lock. Local
  filesystem tests cover both stale and live owners with the stray file.

All 290 affected PDF unit tests passed with
`node --import tsx --test --test-isolation=none`. The PDF package typecheck
and changed-file ESLint and Prettier checks passed.
## Engineering health audit, items H2 H5 H6 H7 H9 H10 H11 (2026-12-07)

Each item was a lead from a read-only audit, checked on the code first.
H1 (branch protection), H3, H4 and H8 were not on this branch's list.

- **H2, Dependabot production bumps fail the package job: confirmed, fixed.**
  PR #1045's `package` job failed with "THIRD_PARTY_NOTICES.md is out of date;
  run node scripts/third-party-notices.mjs", a command that needs a production
  build and the bumped packages installed first. The check now lists the
  packages that came or went and names `pnpm notices`, which installs, builds
  for production and writes the file; on GitHub Actions it also raises an
  error annotation. The file cannot regenerate itself in CI: that would need a
  workflow that pushes to a Dependabot branch (write access), which this
  branch does not add. A production bump still fails `package` until
  `pnpm notices` is committed, by design, but the failure now says so.
  Tests: `third-party-notices.test.ts`.
- **H5, the Restricted Mode suite never runs: confirmed, fixed.** The base PDF
  config ignores `restricted/`, and `test:vscode:restricted`, which the PDF
  README documents, did not exist. The script exists, `test:vscode` runs the
  suite after the PDF specs, and CI and the release workflow get a third
  real-VS Code suite (`pdf-restricted`) on a runner of its own. The README and
  AGENTS.md say so (the README also said CI does not run the real-VS Code
  specs; it does). `test:vscode:restricted` also generates the PDF fixtures a
  fresh checkout lacks, as CI does. Test: every real-VS Code config appears in
  `test:vscode`, `ci.yml` and `release.yml`. The suite had never run in this
  state, and its first run failed both tests. The cause was one spec:
  `restricted/native-links.spec.ts` re-ran the Cmd-click spec in the untrusted
  profile, where VS Code asks the reader to trust the folder before it runs a
  `command:` link, and Lumiere's links to a PDF in a note are such links. The
  Cmd-click did not open the PDF, and the trust prompt it left open blocked the
  next test's setup (every click hit its modal block). That is VS Code's
  behaviour, not a bug to work around, so the restricted folder now holds only
  `restricted-mode.spec.ts`. Run alone (`pnpm test:vscode:restricted`, under
  the shared lock): 1 passed, exit 0.
- **H6, no forbidOnly: confirmed, fixed.** All six Playwright configs set
  `forbidOnly: !!process.env.CI`; the restricted config inherits it. No spec
  has a `.only` today. Test: every tracked config.
- **H7, the plugin boundary skips Lumiere PDF: confirmed, fixed in part.**
  The rule found plugin ids only under `src/plugins/<id>/`. It now covers
  `packages/pdf/src/extension/plugins/<id>/`: another plugin's types stay
  allowed (the `Services` declaration uses them), its code does not. ESLint
  found 13 files, 15 import statements, in six plugins (agentBridge and its
  mcp tools, pdf, pdfBacklinks, pdfBookmarks, pdfHistory, pdfToolbar), not only
  agentBridge/mcp. All import one of four helper modules (`pdf/files`,
  `pdf/panel-target`, `pdfRegions/regions-enabled`, `ideContext/adapter`),
  and each file is allowed its modules by name in `eslint.config.mjs`
  (`pdfCrossPluginImports`), so a new importer is an error. That list is an
  allowance, not a fix; the way out is to move each helper to a home outside
  the plugins or provide it as a service. AGENTS.md's "never import another
  plugin's internals" now has this PDF exception, which the owner should
  confirm. Progress in 0.1.55: the PDF file adapter and the workspace path
  helpers moved out of the plugins (`extension/pdf-files.ts`,
  `extension/workspace-files.ts`), so the list has 5 entries, not 13, and the
  sidecar queue and conditional replacement are shared
  (`host/viewer/sidecar-persistence.ts`). In 0.1.56 the last three helpers
  moved out too (`extension/regions-enabled.ts`, `extension/panel-target.ts`,
  `extension/ide-context-adapter.ts`), so the list and its allowance are gone:
  a PDF plugin imports another plugin's types and never its code, and the
  exception in AGENTS.md is removed. Lumiere's plugins are checked as before.
  Tests: `lint-rules.test.ts` runs the real rule on samples and over every PDF
  plugin file.
- **H9, stale docs: confirmed, fixed.** `IMPLEMENTATION_PLAN.md` lines 35-39
  said `check:full` runs three suites before every push and that GitHub
  Actions does not run the real-VS Code specs; they now say what AGENTS.md and
  CI do. `PARITY.md:48` said Lumiere renders with Mermaid 12.2.0; it ships
  12.4.0. `CAPABILITIES.md:125` is not a Mermaid line: it described how the
  app and DSH open a followed link, hosts that live on a frozen branch; that
  sentence is removed (a test pins that one). Same-kind lines left alone:
  lines 75-86 here (three suites, `xvfb-run`), HANDOVER.md:288 and
  `.github/pull_request_template.md:25` ("CI does not run the real-VS Code
  specs").
- **H10, racy specs: partly confirmed, fixed without a test.** The recorded
  failures were a product bug (the keyboard not returning to the viewer,
  fixed by #1012) and a clipboard readback (fixed by 25d932c4); neither has
  recurred in CI since 2026-12-04. `toolbar.spec.ts:149` already waits after
  every action. `view-controls.spec.ts` ran a dozen view commands back to back
  with only Go to Page waiting for the keyboard, the mechanism #1012
  measured; each now waits with `viewerHasKeyboard`, with no retry. Native
  only, so no unit test; unverified until the PDF `vscode` suite runs. One
  weak assertion left: `toolbar.spec.ts` checks that Select Region Tool is
  absent (`toHaveCount(0)`) right after typing the query, so it can pass
  before the list has filtered. Fixing it needs the palette's DOM, which only
  a native run can show.
- **H11, duplicate @lezer/lr: confirmed, fixed.** 1.4.11 (seven grammars) and
  1.4.13 (three) were both locked and both bundled, about 27 KB minified. Only
  the `@lezer/lr` lockfile entries changed (`pnpm dedupe` would also move
  cross-spawn and semver); `pnpm install --frozen-lockfile` and
  `--lockfile-only` leave it as is. THIRD_PARTY_NOTICES.md was regenerated.
  Test: no CodeMirror or Lezer package is locked twice. The webview bundle
  changed, so `pnpm test:browser` is the check that matters.

Verification: `pnpm check` exit 0. `pnpm package` passed and
left the committed files unchanged. `pnpm test:browser`, `test:quality` and
`test:vscode` were not run here.

Outline clicks and Expand All (owner report 2026-12-08). Clicking a heading in
Markdown Outline moved its rows (with `expandMode` `all` it did not), and Expand
All left the outline scrolled to its end. `ReadingReporter` counted every scroll
more than 250 ms after the caret moved as the reader's, which included the
scroll hold that keeps a jump's heading at the top for 1.5 s while the layout
above it settles (`ViewState.holdAtTop`); a report then laid the accordion out
for the clicked heading and closed the sections above it. A scroll is now the
reader's only after wheel, touch, pointer or key input on the scroller since
the caret last moved, the input the scroll hold itself ends on. Not reproduced
in a scratch real-VS Code run (a 160-heading note with images above the
targets); the reader-input rule is unit-tested. Expand All opens each row with
the tree's reveal, which scrolls to it; VS Code does not apply a
Collapsed-to-Expanded state from a refresh to rows it has not opened (tried in
the same run: the last sections stayed shut), so the reveals stay and Expand
All then reveals the caret's heading, without selecting it. In the scratch run
main's build ended at the last section; this branch shows the selected heading
and every section open.

## 0.1.56 follow-ups, group F (2026-12-14)

**Explorer renames before the first note.** VS Code now activates Lumiere on
`onStartupFinished` instead of searching for `**/*.md`. The language and PDF
activation routes remain. A manifest change alone left Explorer renames
unhandled because `linkUpdates` still waited for `editor/ready`. It now
registers on activation. The bootstrap regression renames Target.md with
zero panels and zero startup listings, and checks the edit to Linker.md.
Obsidian 1.15.1 watches vault renames in `watchVaultChanges` and checks
`alwaysUpdateLinks` in `updateAllLinks`. The default asks (PARITY.md,
Automatically update internal links).

Five paired VS Code 1.148.0 launches with isolated profiles and one note,
before the listener fix, measured the activation events on the same build.
Median `Lumiere.log` activation was 28 ms for each. From the first extension
host log line through activation the medians were 414 and 360 ms respectively.
In a 60,000-file folder without Markdown the old event never fired and the
new one took 29 ms inside activation. No search timeout was logged in those
runs. Separately, moving the listener changed median Markdown bootstrap from
3.83 to 4.07 ms over 101 alternating in-memory samples per variant after 20
warmups. A final native measurement is still needed.

**Excluded files.** Static read of the local Obsidian 1.15.1 archive
(SHA-256 `42bf7f34782752f159d63c17ac6bac4ad01dd55709578f9879f76f8295abb2eb`).
`updateUserIgnoreFilters` and `isUserIgnored` trim entries and test
case-insensitive literal prefixes or slash-delimited regular expressions
against the vault path. Invalid expressions are skipped. See PARITY.md for
the cases. Only explicit VS Code settings enable globs. Switching origins
with identical values recompiles the matcher.

**PDF backlinks.** Obsidian constructs one metadata cache for the vault and
`getBacklinksForFile` resolves its references to the target. The composition
root now exposes Markdown's inverted map and parsed destinations to PDF via
`pdfVaults`. An existing index is allowed to settle. Missing or incomplete
coverage uses the bounded scanner. The viewer and MCP use saved citations,
so an unsaved note in the index needs its saved text. Both ends of a link
use the nearest `.obsidian` folder, as Copy Link for Notes does. A missing
key in a nested vault is never retried in the enclosing vault. The workspace
folder remains the root where no marker exists.

Five paired host measurements used 30,000 real Markdown files, a ready
MemoryVaultIndex, a fake VS Code file listing and panel, and one citation to
each of two PDFs in the last note. Median open to first nonempty overlay
message fell from 1,490 to 0.24 ms for the first PDF. The second took 0.03
and 0.13 ms respectively. First-open searches fell from one to zero,
note reads from 30,000 (870,041 bytes, 40 concurrent) to zero. Neither
second open read notes. This excludes building the Markdown index, PDF
rendering and paint. The large-vault host quality test passed with 37 ms
to ready at 30,000 files.

**Verification.** Build, formatting, lint, typecheck, generated contributions
and localization checks passed. Focused root, Markdown and PDF units passed
via `node --import tsx`. The sandbox blocked the standard `tsx` IPC socket
in `pnpm check`. The alternate full run had eight failing files involving
child processes or loopback sockets (repository, protect-perf, native-blame,
gitInline, layers, agent-bridge-server and both bridge-discovery suites).
Browser, full quality and native VS Code suites remain unverified.

## Lumiere activity-bar container (2026-12-15, `feat/lumiere-container-0157`)

The primary side bar changed without the reader clicking it: Lumiere's views
sat in the Explorer with `when` clauses on the active editor, so its sections
came and went with every tab, and Lumiere hid and restored VS Code's native
Outline (`outline.removeView`, then `outline.focus`, which brings the Explorer
up, over Search too). All of Lumiere's views now live in one **Lumiere**
container in the activity bar, which is always there, and the Explorer and the
native Outline are never touched. This lands the earlier
`feat/lumiere-container` branch on 0.1.57's main, without the PDF Backlinks
view and "Backlinks on by default" (the next branch's), and takes the PDF side
the rest of the way.

What each part became:

1. The container (cherry-picked from `feat/lumiere-container`, conflicts
   against 0.1.57 resolved by hand). A manifest view gains `container`,
   `visibility`, `initialSize` and `welcome`; `scripts/contributions.ts` emits
   the views by container, the container (icon `media/lumiere-activity-bar.svg`)
   and a `viewsWelcome` entry per view; view ids are unchanged, so a view a
   reader moved and keybindings survive. Main had since gated Backlinks and
   Forward Links on the active editor (`whenActive(MARKDOWN_EDITOR)`, a372810d7);
   that gate goes with the move, as Markdown Outline's and Tags' did. The
   Backlinks status bar count still shows only beside a Lumiere note (its own
   decision, a status bar item rather than a view), and `ActiveEditor`
   keeps `customEditorViewType()` for it.
2. Views are gated on the preset and the plugin switch only. A view's welcome
   text shows until its plugin has registered the provider (`<view>.ready`,
   `viewReadyContext`), and its title actions wait for the same key.
3. Markdown Outline stops swapping the native Outline (`outline/focus.ts`
   goes). Lumiere PDF stops too: `pdfOutline/focus.ts`, its `removeView` and
   `outline.focus` calls, the debounce and the restore bookkeeping are gone, with
   `isMarkdownOutlineOn`. The explicit Markdown toggle still targets
   `lumiere.markdown.outline.removeView` and `lumiere.markdown.outline.focus`.
   Neither product calls those commands on VS Code's own Outline.
4. PDF Outline and PDF Bookmarks move to the Lumiere container
   (`packages/pdf/contributes.json`) with no `when`. Their welcome text now
   depends on `lumiere.pdf.pdfActive` (it only chooses the text; it no longer
   decides whether the view exists): "Reading the outline…", "This PDF has no
   outline." and "Open a PDF to see its outline." for the outline; "No bookmarks
   yet." with Add Bookmark, or "Open a PDF to see its bookmarks.", for
   bookmarks. The new strings have zh-cn translations.
5. Parity defaults, from the earlier branch's own commit: Tags nest nothing and
   sort most used first, with Obsidian's four orders. Markdown Outline's Follow
   Cursor stays on, as on main: that commit's off default was reverted, because
   the tree then did not follow the caret. They go with the move; they are not
   part of fixing the churn.

The Markdown Outline and PDF Outline are two views side by side here; the next
branch makes them one.

Tests. `test/vscode/side-bar-stability.spec.ts` is the first commit on the
branch and fails on main in three ways: the Explorer's sections differ between a
note (Markdown Outline, Tags), a PDF (PDF Outline, PDF Bookmarks) and a code
file (none); leaving a PDF with the Explorer's PDF Outline expanded brings the
Explorer up over Search; and there is no Lumiere container. It passes after:
the Explorer lists the same sections for a note, a PDF and a code file, another
container stays shown while tabs change and a note opened from Search leaves
Search shown, and the container holds Markdown Outline, PDF Outline and PDF
Bookmarks whichever tab is in front. `test/unit/view-containers.test.ts` reads
the merged `package.json`: no Lumiere view is in the Explorer but the Cursor
edit-prompt probe, and no Lumiere-container view reads the active editor. The
PDF contribution test pins the container, the missing `when` and the welcome
texts. The outline-jump and PDF specs look in the Lumiere container.
`outline-focus.test.ts` and the Markdown `focus.test.ts` go with their modules.

The follow-up audit found that after opening the first note, switching away
showed “No headings.” even with no active note. Markdown Outline now repeats
the welcome prompt in that case and reserves “No headings.” for an active
note without headings. The native side-bar spec waits for the section headers
before expanding them and shares cleanup with the settings specs.

Startup measurements from the packaged builds used the `Activated in` line
in `Lumiere.log` over 18 paired launches. Main (`154164b4`) and the container
branch both had a median of 28 ms. Means were 27.67 and 28.78 ms respectively.
These samples predate the audit fix for an unused ready key on Cursor's
edit-prompt probe. Only the four deferred Markdown views now opt into
`publishReady`. Unit tests cover the probe registering alone at startup,
without an extra `setContext` call or vault listing. Fresh native measurements
and a native run with the follow-up edits remain to be verified.

## One Outline view for notes and PDFs (2026-12-15, `feat/merged-outline-0157`)

- The Lumiere container has one Outline view (`lumiere.markdown.outline`,
  kept so a moved view keeps its place). The composition root creates it
  before either product starts (`src/outline/hub.ts`); the Markdown outline
  and the PDF outline attach their rows through `outlineHub` and act only
  while their own tab is in front. The view has no `when` clause, so it is
  shown whatever the Markdown switch and preset say; a code file in front
  says what it waits for.
- Its title actions show for a note only while the Markdown outline's
  commands exist (`lumiere.markdown.plugin.outline`) and the note is in
  front (`lumiere.outline.side == markdown`). PDF's three close bindings
  name the PDF side too, so a note in front does not share them.
- Follow Cursor stays on by default, as on main (K's revert of the Outline
  part of 6e2b0585, which this branch is rebased onto); the accordion stays the
  default expand mode. The accordion's open branches belong to one panel
  (K's per-panel model), and the hub also reports a side's open rows as lost
  from the moment it loses the front until its next refresh.
- Judgment call: the arbiter reads the active tab, not each product's own
  "active" flag. `editors.active()` can stay true for a moment after a text
  editor covers the note; the Outline waits until the tab-change event
  reconciles it.
- Tests: the hub (`test/unit/outline-hub.test.ts`) covers note → PDF → code
  file → note, per-side messages, visibility, reveals and lost expansion;
  the PDF outline tests run the real hub over a fake native tree, including
  away and back. Native specs check the single section's title and text.
  Selected-row and follow assertions for the Outline in a native window are
  not added: K's `outline-follow.spec.ts` covers the note's caret.

## Backlinks follows a PDF, and Backlinks and Forward Links are on by default (2026-12-15, `feat/pdf-backlinks-0158`)

- Owner decision: Backlinks and Forward Links are on by default, as Obsidian's
  `backlink` and `outgoing-link` core plugins are. This reverses the 0.1.55
  decision (#1082, "off by default (owner decision)") and the views' placement
  there: they live in the Lumiere container and have no `when` clause that
  reads the active editor, so what #1082 did with the views (hide them beside
  a text editor) is gone with the container (8d55f61a). What remains of it is
  the status bar count, shown beside a Lumiere note and not beside a text
  editor of it. Both `defaultEnabled` and the contributed defaults are `true`
  (`test/unit/contributions.test.ts`, `views/views.test.ts`).
- One Backlinks view, like the one Outline: `ActiveEditor.pdf()` names the PDF
  in the active tab (Lumiere PDF's viewer or any editor on a `.pdf`), and
  `BacklinksTree.setTarget(uri, kind)` follows the note, else the PDF, in
  front. A PDF's roots are Linked mentions only; each row is a note, and each
  line leads with the link's page and quoted passage (`p. 3 · “…”`, the
  passage cut at 60 characters) and keeps the source line as its description,
  so a narrow side bar does not cut the page off a long line (seen in a real
  window); a click opens the note at the link. A link with a page only is
  listed too.
- Which notes: `index.backlinks(pdf)`, then each note's parsed links are
  checked again (`plugins/backlinks/pdf-links.ts`), without reading any note.
  The index resolves a Markdown link in a click's order since 2acada62
  (`linkCandidatePaths`), but it still falls back to any file of that name
  when a click finds none. A Markdown link counts when a click opens
  the PDF (`fileAtLinkLocation`: the first candidate the index holds, by exact
  path); a Markdown embed counts where the vault resolves it, because the
  embed loader asks the vault (`NoteResources.locate`); a wikilink as the
  vault resolves it. The 9-commit branch `feat/pdf-backlinks-view` had to
  scan every file of the PDF's name for this; the index no longer needs it, so
  its scan, `linksToPdf`'s list and the `cb6cc189` refactor were not carried
  over. A row's lines are read when it is first opened (a PDF may be cited by
  hundreds of notes); a note's rows are read with its group, as before.
- Reading a link's fragment is Lumiere PDF's job: `readPdfLinkFragment`
  (`packages/pdf/src/shared/pdf-link-reader.ts`) calls
  `parsePdfDeepLinkFragment`, the root provides it as `pdfLinkFragments`
  (Markdown owns the interface, as it does `PdfOutlines`), and the Backlinks
  plugin injects it optionally. So the view reads a link as the viewer opens it,
  whatever forms the viewer accepts, and there is no second parser to keep
  equal. Without it (a host with no Lumiere PDF) a PDF's rows name no page.
  `test/unit/pdf-backlinks-view.test.ts` runs the real reader with the tree,
  and a passage link the writer produces (`formatPdfDeepLink`) reads back.
  After the text-fragment PR (#1098) the view reads both forms, `#page=N:~:text=`
  (what Copy Link for Notes writes now, `start,end` for a long selection) and
  the older `#page=N#:~:text=`, each as page plus passage, in the same test.
- Starting: `backlinks` is a deferred window feature (it starts on the first
  `editor/ready`), and a PDF opens no Lumiere editor, so a window that only
  reads PDFs would keep the welcome text for ever. `workbenchFeatures`' new
  `startForPdf` option starts the named deferred plugins (only `backlinks`)
  when a PDF is in front or comes to the front; the other deferred plugins
  still wait for a note. A PDF already in front when the window activates is
  looked at only after the plugins starting then are up and a turn of the
  event loop has passed (`startOnPdf`), never inside activation: the first
  version looked synchronously and added 4 to 5 ms to a window restored with
  a PDF tab, which the zero-added-startup rule does not allow. Tab changes
  before that look are left for it.
- This reverses an invariant of #1092 (`src/pdf-vaults.ts`: a PDF-only
  window starts no Markdown parser): with Backlinks on by default, a PDF in
  front makes the vault index and its parser start, in the background, after
  activation. The PDF's overlays keep working meanwhile with the viewer's own
  scan: `pdfVaults.sources` no longer waits for a vault that is still being
  built (`isComplete` and the PDF's file are checked before `settled()`), it
  answers `undefined`, and the viewer asks again when the vault resolves
  (`onChange`) and then reads the index. Before this, a vault started by a
  note was waited for.
- Judgment call: a PDF's status bar count shows beside any tab of a PDF. A
  note's count shows only beside Lumiere's editor because the view followed the
  note in a text editor too, and a PDF has no text editor.
- Tests: `backlinks/pdf-target.test.ts` ports the branch's cases to the shared
  index (clicks, same-name PDFs, letter case, embeds against the embed loader,
  several vaults, stale reads); `backlinks/pdf-host.test.ts` the view and count;
  `editor/bootstrap.test.ts` the start trigger and that activation reads
  nothing; `host/active-note.test.ts` `pdf()`.
- Startup with no PDF in front, measured with `test/vscode/perf.spec.ts` on
  packaged builds (the `Activated in` line of `Lumiere.log`, one fresh VS Code
  per run, runs of main and this branch alternated): main 31, 28, 30, 28, 28,
  28 ms (median 28; an earlier unpaired set of 7 gave 27 to 34, median 28);
  this branch 28, 28, 29, 27, 28 ms (median 28; unpaired runs gave 28 to 42
  under load, median 28 to 29). Backlinks and Forward Links start after the
  first note as before, and the PDF trigger adds one `activePdf()` check and
  two tab listeners to activation. Left unmeasured: the first-paint timings
  the spec also prints, which this change does not touch.
- Startup with a PDF tab already in front (a throwaway harness that passes
  the PDF to the launch command line, not kept; `Activated in` as above, main
  and this branch alternated): main 30, 28, 28, 28, 27, 29, 29, 30 ms (median
  28.5); this branch 30, 30, 29, 28, 26, 30, 31, 29 ms (median 29.5). The
  first version, which looked at the PDF synchronously, gave 32, 33, 34, 33,
  32, 30 ms against main's 28, 30, 29, 28, 27, 28; deferring the look past
  activation removed the difference. In those runs Backlinks listed the
  citing note once the window had settled.
- Checked in a real VS Code (a throwaway spec, not kept): with a PDF opened
  first and no note ever opened, the Lumiere container's Backlinks lists the
  note that cites it, its three links as `p. 2`, `p. 3 · “Part One”` and the
  wikilink line, and the status bar says `1 backlink`.
- `perf.spec.ts` sometimes stalls for 30 s at its palette step on this shared
  machine, on main as well as here: the extension host blocks in `uv_spawn`
  because a forked child waits in an exec-audit hook (`iSendCmdArgsToServer`)
  that cannot write to its server under load. It is not this change.
## Webview views in the host services (2026-12-07)

Groundwork for the Local Graph and File Properties panes, which are webview
views in the sidebar. `WorkbenchViews.webviewView(viewId, { resolve })`
(`shared/host/workbench.ts`) registers a provider; VS Code calls `resolve`
only when it shows the view, so registering loads no HTML or script. The view
handed to `resolve` has the panel's `webview` surface (now the named type
`LumiereWebview`), `visible`, `onDidChangeVisibility`, `onDispose` and
`onPageReady`.

- **New pages.** Views do not retain context: VS Code destroys a hidden
  view's page and loads the same HTML when it is shown again, with the same
  view object. The host cannot see the page load, so `attachWebviewView`
  (`shared/host/webview-page.ts`, pure) marks a page as new after the handle
  is created, after `setHTML`, and after a hidden-to-visible edge, and fires
  `onPageReady` with that page's first message, before the message reaches
  `onMessage` listeners. It may fire for a page that was kept (never misses a
  new one); a consumer answers with its full state. The page must speak
  first, as the graph page's `ready` does.
- **Adapter.** `host/webview-view-adapter.ts` registers each view id with
  `registerWebviewViewProvider` once (`retainContextWhenHidden: false`;
  scripts on, `dist/markdown` as the only resource root, as panels). The
  registration is kept for the extension's lifetime: a provider registered
  again after a plugin restart would not be asked to resolve a view already
  showing, so the disposer only detaches the plugin's handlers and the next
  registration is handed the live view. Panels and views share
  `lumiereWebview` (`host/panel-adapter.ts`).
- **Manifest.** A view may set `type: "webview"`; the generator copies it
  (`scripts/contributions.ts`), which takes extra manifests for tests.
- **Fakes.** `fakeHost` registers webview views and resolves none;
  `fakeViews` records the handlers and `resolveWebviewView(id)` shows one over
  `fakeWebviewView()`, whose page can be hidden, shown, spoken from and
  disposed.

Tests: `test/unit/host/webview-view-adapter.test.ts` (registration, options,
messages, hide and show, dispose and re-resolve, a restarted provider),
`test/unit/views/webview-view.test.ts` (page handshakes, detach, the fake),
`test/unit/contributions-webview-view.test.ts` (generated `type`). Not yet
checked in a real window, since no view is contributed: whether VS Code
reloads a hidden view's page on every hide, and the restart path.

Verification: `pnpm check`.

### Webview views, Codex review fixes (2026-12-07)

- A provider registered again after a plugin restart blanks the live view's
  page first: VS Code skips setting HTML equal to the current HTML, so the
  replacement would otherwise keep the stopped plugin's page, which never
  repeats its first message.
- A disposed view's handle drops its listeners after announcing the
  disposal, so a closed view no longer holds its consumer's callbacks.
- The `fakeViews` disposer detaches the resolved view, as the adapter does.
- `onPageReady` misses a page reloaded while visible (only Developer: Reload
  Webview does that); the interface says so rather than claiming it never
  misses a new page.

Verification: `pnpm check`.

## Local Graph pane (2026-12-07, `feat/pane-local-graph`)

Delivered: the Local Graph pane (`lumiere.markdown.localGraph`), a webview
view in the Lumiere container, collapsed by default, inside the graph plugin
(one plugin, one page bundle: `src/webview/graph/main.ts` picks the panel's
page or the pane's by `data-surface`). Owner decisions applied: Obsidian's
depth (1, range 1–5, now also `graph.localDepth` and the panel's local mode),
its Incoming, Outgoing and Neighbor links toggles, and its filters (search,
Tags, Attachments, Existing files only, Orphans); Graph registers at
activation.

- **Neighbourhood** (`neighbourhood.ts`, pure): breadth-first from the focus
  over `resolvedLinks`, `unresolvedLinks` and `backlinks`. `LinkMaps` already
  keeps backlinks inverted as links resolve (`incoming`), so no pane-side
  reverse map was needed. The edge rule is specified on the triangle
  A → B → C → A in the README and pinned by a test table: a hop draws the
  links it followed; Neighbor links adds the other links among reached nodes.
  With all three on, nodes and directed edges equal the panel's local mode.
  Attachments are searched through only when shown; tag and unresolved nodes
  are leaves.
- **Session** (`local-session.ts`): builds only while visible and after the
  page's `ready`; `onPageReady` clears what the old page showed, so every new
  page gets the full drawing; equal drawings are not sent and keep the
  generation, so clicks still open. One ticket owns the drawing in progress
  and moves on a real note switch, hide or close; `locate` and `settled` are
  rechecked against it, and the click check is keyed by vault root and
  generation. A vault event returns before any work unless the index's
  `paths`, `links`, `tags` or `properties` counters moved. A vault still
  indexing after 150 ms gets an "Indexing notes…" drawing first (an idle
  vault takes a few turns to settle, so a shorter probe drew twice). A
  changed setting (the caps) redraws a visible pane.
- **Preferences**: the page owns its Filters (webview state); the host keeps
  them for the window and returns them in `ready`; drawings never write into
  the controls, so an empty pane or another note keeps them. Obsidian keeps
  local graph options per leaf in `workspace.json`, not `.obsidian/graph.json`
  (recalled, unverified), so nothing is read from or written to `.obsidian`.
- **Activation**: `graph` left the deferred window features; starting
  registers the provider, three commands and listeners. The webview view
  adapter now sets `<viewId>.ready` while a plugin provides the view, so the
  pane's title action (Open Vault Graph) uses `viewTitleWhen`. Webview views
  have no welcome text (VS Code shows it in trees only).
- **Panel fix**: the panel's scheduler returns before allocating a timer when
  no panel is open.

Measurements (`test/quality/local-graph.test.ts`, now part of
`pnpm test:quality`; 3,000 files with 1,000 linked notes, this Linux box):
collapsed activation median 5.5 ms over 5 runs, and 5.8 ms against 6.0–6.3 ms
with Graph still deferred (15-run medians: no measurable cost); restored
expanded, activation to the first complete drawing 132–144 ms (the vault's
first indexing included); first drawing on a settled vault 0.9 ms, reading
one note's links and backlinks (depth 1). Five prose edits in the focused note through
the parse queue: 0 `files()`, 0 `resolvedLinks`, 0 `backlinks` reads and no
drawing; a link edit: 1 and 1 reads, a new drawing; hidden pane, a note
switch and a link edit: 0 reads. Timings are recorded, not budgeted.

Tests: `neighbourhood.test.ts`, `depth.test.ts`, `html.test.ts`,
`test/unit/graph/local-snapshot.test.ts`, `local-session.test.ts`,
`local-persist.test.ts`, the panel scheduler test in `session.test.ts`,
bootstrap (pane provided before any editor), contributions, adapter ready key.
Not checked in a real window: VS Code's hidden-page reload for this view, and
Obsidian's numbers (PARITY.md marks them unverified).

Verification: `pnpm check`.

### Local Graph pane, Codex review fixes (2026-12-07)

- The indexing preview waits 150 ms: an idle vault's `settled()` crosses
  several turns, so the one-microtask probe drew "indexing" then "ready",
  and the second drawing moved the generation under a click.
- The page leaves the canvas alone when only a drawing's status changed, so
  that change no longer stops a layout that was still starting; any other
  change is laid out again.
- A Filters edit made before the host answers `ready` is not overwritten by
  the answer.
- A changed setting redraws a visible pane, so a raised or lowered cap
  applies.
- A hidden pane does not read the note in front on tab changes.
- A focus path too long for the protocol is refused with a message instead
  of failing to send.
- The two host quality files run one after the other
  (`--test-concurrency=1`).

Verification: `pnpm check`.

## Bases blocks in the note (2026-12-20, `feat/inline-base-blocks`)

A fenced `base` block now draws its base in Live Preview, as in Obsidian,
rather than staying code. The block holds the same YAML as a `.base` file,
and its `this` is the note that holds it, so `file.hasLink(this.file)` lists
the note's backlinks. Obsidian's behaviour comes from its help pages and a
static read of 1.15.1's `app.js` (PARITY.md, "A fenced `base` block").

- Embeds registers the block (`base-block.ts`: Live Preview block with
  `editing: "reveal"`, a 256 px reserve, and a `render/fence` listener).
  `mountBaseBlock` (`base-mount.ts`) loads the Bases runtime and the vault's
  notes together and draws through the `.base` embed's renderer, which now
  takes no target and then draws no Open button.
- Resources adds a `bases` request (`resources.bases(source)`). It answers
  from the panel's existing base snapshot, with the entry of the note at
  `source` as `this`, and only for a note the page showed. The page's copy
  of the snapshot (`PageBaseSnapshot.entriesAfter`) is shared with `.base`
  embeds, and a note's blocks share one request while it runs
  (`shareWhileRunning`, extracted first in its own commit).
- Leading tabs read as four spaces, as Obsidian reads them.

Speed: a note with no `base` block or `.base` embed downloads nothing more.
Production build against `origin/main` (8b3d64d1), sizes uncompressed:
`editor.js` 702,164 → 702,811 B (+647, the request and its schema), the
embeds feature chunk 108,627 → 110,197 B (+1,570, the block registration),
and the lazy `base-embed` chunk 40,519 → 40,608 B. A unit test checks that
`base-block.ts` pulls in no `markdown/bases/` module.

Known differences (embeds README): Obsidian's whole toolbar and its writing
of toolbar changes back into the block, and its redrawing as the vault
changes, are not matched; a block is drawn again when its text changes or
the note is drawn again.

Tests: `test/unit/embeds/base-block.test.ts` (fence recognition, `this` in
the note and in an embedded note, tabs, invalid YAML, a pass that ended,
no static Bases import) and `test/unit/resources/bases.test.ts` (host and
page over the RPC pair: one request, a vault change, an unknown note
refused). Manual scenario: embeds 9.

Verification: `pnpm check`, `pnpm test:browser`, `pnpm test:quality`.

### 2026-12-21 — Hand editing in Properties

Properties infers JSON from the value and leaves the vault type registry
unchanged. The sheet creates a textarea on first use and commits valid JSON
through the YAML draft path. A value that cannot round-trip independently
shows its own YAML slice for replacement. The opening estimate still uses a
line scan. Unit tests cover inference, editing, validation and height. The
owner-approved browser cases cover committing a two-object list and keeping
an invalid draft until Escape.

## Link previews · December 2026

Hover previews show the target name and grow away from the source link.
The opening delay survives pointer jitter. Escape cancels queued work.
The first pass of a long note is bounded where possible. Scrolling toward
the end renders the complete target, including a fence at the old cutoff.
The optional plain-hover setting and target label draw on
[Vsidian’s preview design](https://github.com/ONEGAYI/vsidian/blob/main/docs/features.md).

## VSCodian · December 2026

The successor extension has its own Marketplace identity, editor IDs,
command prefix, settings and default annotation folder. Historical releases
and live repository URLs still point to Lumiere. Disable Lumière before
enabling VSCodian. The offline settings helper writes a separate copy and
can keep annotation files at the existing path.

The isolated native source-link scenarios now place the caret using the
same visible link coordinates as modifier-click. A forced DOM click could
land after Monaco had already replaced the span.

## Outline labels · December 2026

The VSCodian tree already displays parsed heading titles. VS Code 1.148.0
adds Markdown heading markers in its separate Explorer Outline. Compared
both trees in an isolated window on the same note and added a unit test
for nested headings and literal hashes. The user guide covers how to keep
VSCodian's tree next to the file list.

## Project navigation · December 2026

The Projects view reads the vault index and shows one shared resource map,
active projects and a collapsed Archives group. Each project exposes the
overview, map and existing logs. Individual notes remain reachable from
their maps. The tree updates on path changes and resolves a row’s target
against the current index when clicked.

In an isolated VS Code 1.148.0 window, the packaged extension opened the
shared map, project overview and project map. Outline showed nested titles
without heading markers after Expand All. Adding and renaming a project
updated the tree. The example in the README uses a disposable study vault.

## Caret visibility · December 2026

Ordinary caret reveals now reserve space for the sticky headings at the
destination and up to three lines of context. Short split panes use less
space. Explicitly aligned heading jumps and restored positions keep their
own margins.

In a disposable VS Code 1.148.0 window with three sticky headings, moving
up through a 240-line note put the caret 81 pixels behind the bar. The
same key sequence now leaves 90 pixels clear. Downward movement went from
5 to 90 pixels of space. The Markdown type checks, 5,158 unit tests and 42
browser cases for jumps, scrolling and Vim caret movement passed.

## Folder links in VSCodian · December 2026

Integrated the folder-note default from #1118 into the VSCodian settings,
including the Chinese translation. A link to a folder now opens its
`index.md` by default. A custom filename, an empty setting and the Explorer
fallback follow the same rules as the upstream change. The navigation and
vault resolver tests cover rooted paths, missing notes and overrides.

## Switching link previews · December 2026

The old card's close timer now disposes only that card. A steady hover on
the next link keeps its own timer. Leaving the next link cancels its timer,
while entering the first card or focusing its button keeps that card open.
Unit tests cover switching, late responses, cancellation and keyboard focus.

## Project visibility · December 2026

The Projects view now listens to each workspace vault index for changes
to excluded files. Keeping that subscription while every row is hidden
lets the view reappear immediately. Unit tests exercise exclusion and
restoration without a file edit, replacement of the active vault index,
workspace folder removal and disposal.

## Property value height · December 2026

Every property value is now at most 140px tall and scrolls past that. A
list of 24 objects drew 2,066px of JSON unfocused and 240px while edited;
focused text reached 300px and lists had no limit. The height estimates
use the same limit. Pressing a value's scrollbar scrolls it and no longer
opens its editor. Unit tests cover the limit, the estimates and the press.
