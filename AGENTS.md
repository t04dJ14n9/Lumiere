# Agent instructions

One VS Code and Cursor extension, "VSCodian — Obsidian-style Markdown Editor & PDF Reader", in a pnpm
workspace. Everything is a plugin. The whole-repository map is
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md):

| Path | What it is | Read first |
| --- | --- | --- |
| `packages/core` | The plugin core on Cordis | its README.md |
| `packages/agents` | What both products hand to agents | its README.md |
| `packages/scroll` | How both products read a wheel or trackpad scroll (axis locking) | its README.md |
| `packages/markdown` | VSCodian: Obsidian-like Live Preview | its DESIGN.md |
| `packages/pdf` | VSCodian PDF: EmbedPDF viewer with agent links | its README.md, AGENTS.md |
| `src/extension.ts` | The composition root: one plugin tree for both | |

`main` is the VS Code and Cursor extension only; the hosts outside VS Code are
frozen on the branch `hosts-snapshot-2026-11-21`. It takes no merges from
`main`; do not port changes to it or add a host back without the owner.

What the owner has decided is in [docs/DECISIONS.md](docs/DECISIONS.md). Add
a new decision there, and record a changed Obsidian behaviour in
[packages/markdown/docs/PARITY.md](packages/markdown/docs/PARITY.md).

If the task is a user / third-party custom plugin, read
[packages/markdown/AGENT.md](packages/markdown/AGENT.md) and implement it as a
**separate VS Code extension**, not under `src/plugins/`.

## Rules

- PR review layers: see [REVIEW.md](REVIEW.md).
- Pure code runs anywhere, with no DOM, VS Code or Node APIs:
  `packages/core/src`, `packages/agents/src`, `packages/scroll/src`, and
  `src/shared` and `src/markdown` in each product.
  The tsconfig projects and the `architecture/boundaries` lint rule enforce
  this.
- Every capability is a plugin (`packages/markdown/src/plugins/<id>/`,
  `packages/pdf/src/extension/plugins/<id>/`). A plugin declares what it reads
  (`inject`) and what it publishes (`provides`); the core refuses anything
  else, and the dependency graph is built from those declarations. Reach
  other capabilities through injected services and typed events, never by
  importing another plugin's internals (the `architecture/boundaries` lint
  rule enforces it; a PDF plugin may still import another's types). Register
  side effects through the plugin's context so they are undone when it
  stops.
- Markdown plugins reach VS Code only through the host services in
  `packages/markdown/src/shared/host` (`hostDocuments`, `hostCommands`,
  `dialogs`, `settings`, `workspace`, …); their VS Code adapters live in
  `src/host/services`. Inject the narrowest service that does the job, and
  fake it in tests with `fakeHost(overrides)`.
- A Markdown fix goes in the plugin, never as a special case in
  `src/host`.
- The `TextDocument` owns text, saving and undo. Webviews only synchronize.
- Webviews are untrusted. Every message has a schema and is validated in
  both directions; the host re-checks paths and containment.
- Track editors per panel, never by file path: one file can be open twice.
- Each product owns its settings prefix (`vscodian.markdown.`, `vscodian.pdf.`)
  and its commands; one product's settings commands never show or write the
  other's.
- Keep the Copy Link for Agents reference wording compatible with LLM Wiki
  (`@path#start-end`). What both products hand to agents (the handoff text,
  the IDE context packet) is defined once, in `packages/agents`.
- User-facing text follows VS Code's display language. Write it with `t()`
  from `@workshop/l10n` (English text as the key, `{0}` placeholders, whole
  sentences), called where the text is shown, never in a module-level table.
  Manifest text comes from `package.nls.json` (`pnpm contributions`). Add each
  new message's translation to `l10n/<language>/<area>.json` (`manifest.json`
  for the manifest); `pnpm l10n --check` fails on a missing one. Text agents
  or files read (MCP tool text, saved data, logs, command and setting IDs)
  stays English.
- Obsidian is a behaviour reference only. Never copy its code, CSS or assets.
  Compare in a disposable vault, never the owner's.

## Testing policy

- New automated coverage is unit tests. A browser or real-VS Code test is
  added only with the owner's approval.
- Keep the existing suites passing, the tests added later with approval
  included. The quality checks (`pnpm test:quality`,
  packages/markdown/test/quality) gate every merge (see "Merge gate").
- The owner accepts a feature by hand, against
  [packages/markdown/docs/MANUAL_TEST_PLAN.md](packages/markdown/docs/MANUAL_TEST_PLAN.md);
  add the scenarios of new behaviour there.
- On a busy machine, `WORKSHOP_TEST_CONCURRENCY=1` (root, core, agents, scroll
  and l10n suites) and `MARKDOWN_WORKBENCH_TEST_CONCURRENCY=1` (Markdown) limit
  unit-test workers without changing assertions or deadlines.
- To run the real-VS Code specs on the built checkout without installing a
  VSIX, set `MARKDOWN_WORKBENCH_TEST_UNPACKAGED=1` (Markdown) or
  `VSCODE_TEST_USE_SOURCE=1` (PDF).
- On macOS an empty test home can ask for Keychain access.
  `VSCODE_TEST_MOCK_KEYCHAIN=1` makes the PDF specs use Chromium's mock
  Keychain; only for throwaway profiles with no real account.

## Code norms

Write for a human reader who knows TypeScript and CodeMirror but not this
code. `pnpm check` enforces the mechanical part:

- Prettier formatting (`pnpm format` fixes it; `.prettierignore` lists what it
  skips).
- Braces on every block and one declaration per statement.
- In `src` (not tests): no nested ternaries; nesting depth at most 4;
  functions at most 60 lines, not counting blank lines and comments;
  cyclomatic complexity at most 15; at most 4 parameters (pass an options
  object instead); files at most 400 lines; no class spread across files
  through `this:` functions attached as fields.

All source meets these limits except the PDF code still being split to them
(the viewer's React hooks and the agent integration). That exemption is listed
in `eslint.config.mjs`, pinned in `test/unit/lint-rules.test.ts`, and only
shrinks. When porting a long source function, rewrite it rather than copying
it. Another rule may have
a genuine exception (a type-only declaration merge, an untyped dependency): an
inline `// eslint-disable-next-line <rule> -- <reason>`, added to the reviewed
list in `test/unit/lint-rules.test.ts`. That test fails if the old backlog file
returns, if a limit changes, or if an exception is not on its list.

What the linter cannot check:

- **Split by responsibility, not by length.** A function does the one thing
  its name says. An extracted unit receives only the state it needs, as
  parameters or a narrow interface, never the whole owner object. Moving code
  unchanged into another file to meet a limit is not a fix.
- **A plugin's `apply` reads as a table of contents**: a short sequence of
  named registrations (`registerFoldGutter(ctx, options)`), each defined below
  it or in its own module.
- **Names say what things mean** in the domain (`revealSourceAroundCaret`, not
  `handle` or `run2`). Booleans read as predicates (`isRevealed`,
  `hasFocus`). Avoid abbreviations other than well-known ones (`id`, `url`,
  `rpc`).
- **Prefer early returns** to nested conditions, and narrowing to the non-null
  assertion `!`. Use `!` only where an invariant guarantees the value.
- **Comments explain why**: invariants, ordering constraints, races, browser
  and VS Code workarounds, and anything a reader might otherwise "fix" by
  mistake. Do not narrate what the next line does.
- **Rewrites preserve behaviour.** Never mix a behaviour change into a
  readability commit. If a rewrite exposes a bug, fix it in its own commit
  with a unit test. Extracted pure logic gets unit tests.
- **Plugin READMEs** follow this template and contain no project status:
  1. What it does, in one or two sentences, in user terms, with the Obsidian
     equivalent.
  2. How it works: the main flow in a short paragraph.
  3. Files: one line per file.
  4. Services injected and provided, events listened to and emitted,
     settings.
  5. Limits and known differences from Obsidian.

## Checks

Before every push, in this order:

```sh
pnpm check
pnpm test:browser  # each product's Chromium suite
pnpm test:quality  # scroll smoothness and opening speed budgets
```

Before merging a pull request, and before pushing a change to editor
integration (anything that imports `vscode` or runs in the extension host,
the webview's HTML and resource loading, and `package.json` contributions:
activation, commands, keybindings, menus, settings), also:

```sh
pnpm test:vscode   # both products in a real, isolated VS Code window
```

`pnpm check:full` runs all four in that order. On Linux, `pnpm test:vscode`
opens VS Code on a private 1920×1080 Xvfb display of its own (the specs
measure layouts a small screen changes; `xvfb-run`'s default is 640×480), so
a headless box needs no `xvfb-run`; `VSCODIAN_VSCODE_DISPLAY=inherit` keeps
your display instead, to watch the window. On a Mac with more than one
screen, the test window opens maximized on the built-in screen, off the
external ones. CI's `vscode` job runs the real-VS Code specs (`test/vscode`,
`packages/pdf/test/vscode`, and its `restricted` folder, a launch with
workspace trust on) in the VS Code release pinned in
`test/vscode/vscode-version` (bump it to test a newer one). Cursor cannot run
there, so a Cursor-only change still needs a local run in Cursor.

A dependency bump changes the versions of the packages the build bundles, and
`THIRD_PARTY_NOTICES.md` is generated from them, so CI's `package` job fails
until it is regenerated. It names the packages that changed; fix it on the
bump's branch with `pnpm notices` (it installs, builds for production and
writes the file) and commit the result.

## Merge gate

A pull request merges only when CI's `check`, `browser`, `quality` and
`vscode` jobs pass. When GitHub Actions cannot run (a billing block), run
`pnpm check`, `pnpm test:browser`, `pnpm test:quality` and `pnpm test:vscode`
locally, one after another, and say so in the pull request. The quality
checks hold scrolling smooth and notes quick to open (packages/markdown/test/quality/README.md); their budgets
live in `budgets.ts`, and raising one needs the owner's approval and the
measurement that shows why.

No suite retries a failed test, and no job is rerun until it passes: a spec
that fails only sometimes has a race, and the fix is in the spec or the code
(wait for the state the next step depends on), never a retry. Timing checks
judge the median of several runs (`test/quality/samples.ts`), so one slow
run cannot fail them.

Merge in batches: when several pull requests are green, merge them one after
another, then release once, rather than releasing after each.

A pull request never edits a CHANGELOG.md. It adds its entries as one file
named after its branch, `changes/<branch>.md` for CHANGELOG.md and
`packages/<package>/changes/<branch>.md` for a package's changelog
(changes/README.md), so no two pull requests conflict there and a batch
merges without rebasing each one.

Run suites sequentially, including across shared worktrees. Use a private
display and the test harness's isolated profile, never the owner's or a demo
profile. If a test port is occupied, identify its owner before proceeding;
do not kill unrelated processes or reuse another checkout's server.

Run Prettier from the repository root: `.prettierignore` there keeps the
test fixtures (whose hashes are pinned) as they are.

Do not push or publish to the Marketplace without the owner's approval.

## Releasing

With the owner's approval, and once every change it ships is merged: on
`main`, run `pnpm changelog X.Y.Z` (`--pre-release` for that channel). It
folds the change files into the changelogs under `## X.Y.Z (YYYY-MM-DD)`
(`(pre-release, YYYY-MM-DD)`), deletes them and sets `package.json`'s
`version`. Read the result, commit it as "Release X.Y.Z" straight to `main` (no pull request: the release
workflow runs the merge gate's suites on that commit before it publishes),
push, then push the tag `vX.Y.Z` on that commit.
