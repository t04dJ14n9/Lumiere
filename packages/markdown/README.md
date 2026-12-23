# VSCodian

[![CI](https://github.com/t04dJ14n9/vscode-markdown-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/t04dJ14n9/vscode-markdown-workbench/actions/workflows/ci.yml)

Obsidian's editing experience for Markdown in VS Code and Cursor: Live
Preview that reveals syntax at the caret, wikilinks resolved the way
Obsidian resolves them, embeds, callouts, properties, tables, math,
diagrams, footnotes, tasks and tags, with VS Code keeping the text, saving
and undo.

Every feature is a plugin you can switch off, and other extensions can add
their own through a versioned API.

## Install

VSCodian ships in the **VSCodian — Obsidian-style Markdown Editor & PDF Reader** extension
([`t04dJ14n9.vscodian-editor`](https://marketplace.visualstudio.com/items?itemName=t04dJ14n9.vscodian-editor)
on the VS Code Marketplace). Search for **VSCodian** in the Extensions view, or
install that listing. To build a VSIX yourself, from the repository root:

```sh
pnpm install
pnpm package
code --install-extension vscodian-editor-0.2.1.vsix
```

To try it without touching your own setup, install it into a throwaway
profile as described in [docs/MANUAL_TEST_PLAN.md](docs/MANUAL_TEST_PLAN.md#build-and-install-into-an-isolated-profile).

## Use

- Notes open in VSCodian, the default editor for `*.md`; **Open as Text** or
  `"workbench.editorAssociations": { "*.md": "default" }` keeps VS Code's text
  editor. **Use VSCodian for Markdown in This Workspace** pins VSCodian for one
  workspace when user settings send Markdown elsewhere.
- A folder containing `.obsidian/` is a vault: links, tags, backlinks and
  search work within it. Without one, each workspace folder is a vault.
- **Toggle Live Preview/Source Mode** and **Toggle Text Editor** (Ctrl+E;
  Command+E on macOS) switch between VSCodian and VS Code's text editor;
  **Open as Text** opens VS Code's text editor on the same document.
- **Go to Heading…** (Ctrl+Shift+O; Command+Shift+O on macOS) searches the
  active VSCodian note's headings. **Toggle Outline** (Ctrl+Alt+O;
  Control+Command+O on macOS) shows or hides its heading tree, including after
  moving the view to another sidebar or the panel. In VS Code 1.142 and later,
  VS Code's breadcrumbs also show a VSCodian note's headings, and its native
  Outline does too where Markdown Outline is turned off.
- **Manage Plugins** opens the plugin switches
  (`vscodian.markdown.plugins.<id>.enabled`); **Show Plugin Status** lists
  every plugin and why one failed or is waiting.
- **Copy Link for Agents** (right-click a selection) copies the passage
  and its `@Note.md#a-b` line link for your agent. It opens a chat only
  when the editor's own chat is the only agent, or when
  `vscodian.markdown.copyLinkForAgent.target` picks one. Plain Ctrl/Cmd+C
  copies text.
- **Copy Link for Notes** (right-click a selection, just below Copy Link for
  Agents) copies the passage quoted with `>`, a blank line and a Markdown
  link that reopens those lines, `[Note, lines 12-18](/notes/Note.md#L12-L18)`,
  for pasting into another note. It only copies, and shows even when the
  agent bridge plugin or the Obsidian preset is off. The note must be inside
  a workspace folder.
- **Copy Bridge Envelope** copies the
  versioned JSON selection (`docs/bridge-envelope.md`). Agent PDF Viewer
  is optional.
- **Attachments** save dropped, pasted, and HTML-paste images into
  `files.attachmentFolder` under `YYYY-MM-DD HH.mm.ext` names with
  Markdown or WikiLink embeds from the Links settings.
- **Open Copied Agent Reference** opens `@Note.md#30-32` in Markdown
  VSCodian and selects those source lines. It prefills the reference from
  the clipboard for you to confirm or replace; surrounding quotes are fine.
  Relative paths stay inside workspace folders, with a choice if more than
  one folder matches. Full note URIs also work, including remote files.
  This explicit command is the fallback when clicking an agent's link opens
  the note without its line range; it does not intercept native chat clicks.
- `vscodian.markdown.editor.fontSize` (8 to 48, default 16, Obsidian's body
  size) sets the note text size, replacing `editor.fontSize` for notes;
  headings, tables, code, properties, footnotes and line numbers scale with
  it, live. `vscodian.markdown.editor.lineHeight` (1 to 3, default 1.5,
  Obsidian's) is the line height as a multiple of that size, so lines scale
  with it too. The font family, weight, letter spacing and ligatures still
  follow `editor.*` for Markdown files; `editor.lineHeight` no longer applies.
- `vscodian.markdown.editor.dragScrollSpeed` makes mouse text-selection
  auto-scroll faster near the note's edges. It is a multiplier from 1 to 10
  (default 4); 1 restores CodeMirror's original speed. Changes apply live in
  Live Preview and Source mode. Table-cell selection and row/property
  reordering keep their existing edge-scroll behavior.
- **VSCodian: Open Settings** opens the Settings UI filtered to this
  extension. **Change Setting…** lists every setting of the extension (by
  plugin, with its value) and edits the one you pick by its type. **Set Note Font Size**, **Toggle Line Numbers**, **Toggle
  Readable Line Width**, **Toggle Mermaid Diagrams**, **Toggle Inline Title**
  and **Toggle Vim Mode** change the same `vscodian.markdown.*` settings the
  Settings UI shows, in the workspace settings when the workspace sets them
  and in the user settings otherwise. They keep no state of their own, so
  edits in the Settings UI or `settings.json` and the commands always agree.
- `vscodian.markdown.preset: "minimal"` loads only the core editor.
- `vscodian.markdown.debug.logging` writes debug lines to the **Markdown
  VSCodian** output channel.

### In Cursor

Cursor opens `*.md` in its own **Markdown Editor**, with a **Preview |
Markdown** switch in the editor's top-right corner. **Use VSCodian
for Markdown in This Workspace** writes a workspace editor association, which
takes precedence over Cursor's editor for notes opened afterwards; reopen
tabs that were already open.

Tools also open notes in a new plain text tab: a Markdown link in a chat,
or a review card's open arrow. `vscodian.markdown.editor.reclaimTextEditor`
(`auto`, on only in Cursor) reopens such a note in VSCodian and closes the
text tab, for notes the workspace association routes here; it does the
same for a note switched into Cursor's own Markdown editor. Some tools
(Claude Code `open_file`) replace a VSCodian tab in place with the text
editor; that path is **not** reclaimed unless you opt in with
`vscodian.markdown.editor.reclaimInPlaceTextEditor: true` (default off). It
only applies while reclaim is on, so in VS Code also set
`reclaimTextEditor` to `on`.
Explicit native choice stays: **Open as Text**, **Toggle Text Editor**,
and **Reopen Editor With… › Text Editor** when they set the bypass /
reader-text keep, plus Cursor Edit/Chat handoff, until its last text tab
closes, including across a window reload, and a find or a jump inside it
does not move it. With the in-place option on, a first Reopen With Text
without bypass may reclaim (Open as Text / Toggle remain the supported
stay-native paths). Diffs, Git views and untitled files are left alone.
Set reclaim to `off` to keep Cursor's behaviour, or `on` to use it in VS Code too.

Markdown diffs from Source Control stay VS Code's text diff unless
`vscodian.markdown.gitDiffEditor.diffEditor` is `rendered`; then they open as
both versions rendered side by side. **Open Rendered Git Diff** opens one
against HEAD for the active note either way.

The native suite runs against Cursor with
`VSCODE_EXECUTABLE=<cursor install>/cursor pnpm test:vscode`.

[CAPABILITIES.md](CAPABILITIES.md) lists every plugin, its default and how
it differs from Obsidian. The extension's commands are under **VSCodian** in the command palette.

## Extend

Other extensions add plugins (markers, actions, link handlers, code block
renderers) through API v1: see [API.md](API.md) and the sample plugin in
[test/fixtures/sample-plugin](test/fixtures/sample-plugin/).

## Develop

```sh
pnpm install
pnpm check          # format, lint, types, unit tests, generated contributions
pnpm test:browser   # webview smoke tests in Chromium
pnpm test:vscode    # native suite in an isolated VS Code profile (CI runs it too)
pnpm check:full     # check, test:browser and test:vscode, in that order
pnpm package        # VSIX; checks THIRD_PARTY_NOTICES.md is current
```

**Before every push run `pnpm check` and `pnpm test:browser`. Before merging a
pull request, and before pushing a change to editor integration, run the full
local check, `pnpm check:full`**, which adds `pnpm test:vscode` (on Linux it
opens VS Code on a private Xvfb display of its own; see AGENTS.md). GitHub Actions
does not run the real-VS Code specs (`test/vscode`): they were flaky under
load. AGENTS.md says what counts as editor integration.

Read [AGENTS.md](AGENTS.md) before changing code. [DESIGN.md](DESIGN.md)
describes the architecture, [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
records each phase, and [docs/MANUAL_TEST_PLAN.md](docs/MANUAL_TEST_PLAN.md)
is the owner's acceptance plan. Obsidian is a behaviour reference only; no
Obsidian code, CSS or assets are used.

## CI and quality gates

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull
request and on pushes to `main`. Each job, and how to run it locally:

| Job | What it proves | Locally |
| --- | --- | --- |
| `check` | Prettier, lint (with the code-norm limits), typecheck, unit tests and generated contributions pass | `pnpm check` |
| `check (windows)` | The unit tests pass on Windows | `pnpm test` |
| `browser` | The webview suite in Chromium; on failure, `test-results/` is uploaded | `pnpm test:browser` |
| `quality` | Scroll smoothness and opening speed stay within their budgets | `pnpm test:quality` |
| `package` | `pnpm package` builds the VSIX, leaves committed files unchanged, and the VSIX is under 20 MB with no tests, sources, source maps or unreviewed secret-shaped strings, and the PDF engine once; the webview entry and the extension host grow no more than 10% over `scripts/bundle-baseline.json`; the VSIX is uploaded as the `vsix` artifact | `pnpm package && bash .github/scripts/check-vsix.sh *.vsix 20 && node scripts/bundle-size.mjs` |
| `secret-scan` | gitleaks finds no secrets in the git history | `gitleaks git --redact .` |
| `audit (advisory)` | `pnpm audit --prod`; a warning, never a failure | `pnpm audit --prod` |

The real-VS Code specs (`pnpm test:vscode`) are not a CI job: run them locally
before merging (see Develop). Cursor cannot run in CI either, so test it by
hand with
`VSCODE_EXECUTABLE=<cursor executable> pnpm test:vscode`. CI never
uses API keys or other secrets. Dependabot proposes grouped npm and
GitHub Actions updates weekly.

Pushing a tag `v<version>` that matches `package.json` runs
[`release.yml`](.github/workflows/release.yml). It checks that the tag's
commit is on `main`, runs `pnpm test:browser` and `pnpm test:quality` on it,
then `pnpm check`, Marketplace Trusted Publishing, and a GitHub Release
with the VSIX attached. The version's `CHANGELOG.md` heading picks the
channel: `(pre-release, …)` packages with `pnpm package:pre-release` and
publishes a pre-release (a GitHub pre-release too), any other heading
`pnpm package:release` and a release. The job checks the VSIX's own
pre-release mark, which is what the Marketplace reads, before it publishes.
The jobs use `ubuntu-latest` by default. Set the repository variable
`RELEASE_RUNNER` to a JSON array such as
`["self-hosted","vscodian-release"]` to use a labelled self-hosted runner when
hosted Actions minutes are unavailable.

## License

MIT. Bundled packages and their licenses are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

### Precise jumps within a note

Use **VSCodian: Go Back in Note** / **Go Forward in Note**, also
available as note-title arrows, to revisit deliberate link, heading, footnote,
explicit find-match and API/reference jumps. The 100-entry history belongs to
one note pane, stays in extension-host memory across webview recreation, and is
cleared when that pane closes or the host restarts. Split panes are independent.
Ordinary scrolling and typing do not add entries. VS Code handles cross-file
Back/Forward; Vim's Ctrl+O/Ctrl+I remain its own jumplist.
