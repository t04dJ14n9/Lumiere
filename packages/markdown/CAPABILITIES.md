# Capabilities

What VSCodian does, plugin by plugin, and where it differs from
Obsidian. Each plugin's README (`src/plugins/<id>/README.md`) has the
details. "Default" is the `obsidian` preset; the `minimal` preset loads only
the core plugins. No row here is an Obsidian parity claim until the owner
records it in `docs/PARITY.md`.

Three defaults deliberately differ from Obsidian 1.15.0's, which has readable
line length **on**, the inline title **on** and line numbers **off**. Here
readable line length is **off**, the inline title is **off** and line numbers
are **on** (owner decision, DESIGN §15.3), so a fresh profile shows text
filling the pane, no title above the note and a line-number gutter. They are
product choices for VS Code, not parity claims.

## Core (always on)

| Plugin | What it does | Differences and limits |
| --- | --- | --- |
| document | One text shared by every panel and VS Code's text editor; VS Code owns save, EOL and undo | Typing groups for undo like Obsidian; history is VS Code's |
| editor | Per-pane precise-jump Back/Forward (100 locations, in memory), geometric restoration, and the CodeMirror editor in a webview, view state per panel, settings for mode, readable line length (700 px; off by default, Obsidian 1.15.0's is on), strict line breaks, right-to-left, tabs; the note's own font size (`vscodian.markdown.editor.fontSize`, 16) and line height (`vscodian.markdown.editor.lineHeight`, 1.5 times the size), Obsidian's defaults; family, weight, letter spacing and ligatures follow VS Code's `editor.*` settings for Markdown files; **Copy Link for Notes** copies the selection quoted with `>` and a link that reopens its lines, `[Note, lines 12-18](/notes/Note.md#L12-L18)`, which shows with the agent bridge off | Panels of one note keep separate selections, scroll and folds. A selection dragged out of the note continues only past its top and bottom edges, at one speed, until the pointer returns (a webview gets no pointer events outside it). VS Code's `editor.fontSize` and `editor.lineHeight` do not apply to notes (owner decision, 2026-10-10); headings keep Obsidian's sizes and line heights |
| dialect | Obsidian-flavoured Markdown: wikilinks, embeds, tags, highlights (coloured by a round or square emoji), comments, callouts, footnotes, math, block IDs | Grammar is fixed; plugins cannot change parsing |
| render | Sanitized HTML for rendered blocks | Scripts, forms, objects, embeds and `srcdoc` are removed; application links (`obsidian:`, `zotero:`) are kept and confirmed before opening |
| livePreview | Syntax hidden except where the selection is while the note has the focus; rendered blocks crossed as one unit; a complete HTML element written in a line is drawn (`<br>`, `<img>`, `<a>`, `<abbr>`, `<details>`, …), and the text tags stay editable | No Reading view (DESIGN §25.8); comments stay visible, faint, as in Obsidian |
| commands | Obsidian editor command IDs, save/undo/redo/close, Open as Text | Commands act on the active panel |
| publicApi | Versioned extension API, plugin management, and **Open Copied Agent Reference** | Explicit `@path#lines`/full-URI navigation; native chat clicks and global cross-extension history are unchanged |
| vault | Index of every note: link resolution like Obsidian's, resolved and unresolved links, tags, aliases, headings, blocks | `.obsidian` marks a vault; without it the workspace folder is the vault. 50,000-note cap (other files capped apart); hidden folders, `node_modules` and, in VS Code, `files.exclude` skipped |
| resources | Contained file access for embeds and previews; the vault's files for bases (every file, as in Obsidian, with created and modified times) | Files outside the vault and escaping symlinks are refused |
| inspectLayout | While a diagram or image is open in its Inspect dialog, or the Vault Graph is open, VS Code's side bars and panel are closed so the view has the window's room, and the ones that were open come back afterwards | Which parts were open is read from how the view's size changes, since VS Code does not say; a note in a separate window cannot be measured, so the main window's parts stay closed afterwards. No setting; Zen Mode is not used |

## Features (on by default unless noted)

| Plugin | What it does | Differences and limits |
| --- | --- | --- |
| properties | The properties sheet: every type, chips, type menu, sort, drag, structured copy and paste, and suggestions of earlier values, note links and tags; dates and times in Obsidian's segmented field with a calendar and a time list, shown as the date settings say, in Bases too | Type choices are stored per vault by this extension |
| inlineTitle | Off by default. The file name above the note; edit it to rename | Off so line 1 starts at the top, as in VS Code; a deliberate difference from Obsidian 1.15.0, which shows it by default. Only saved local files can be renamed |
| links | Mod-click (or a middle click) opens a link in a new tab and Mod+Alt-click to the side, as in Obsidian; at the caret Alt+Enter follows the link, Mod+Enter opens it in a new tab and Mod+Alt+Enter to the side ([Hotkeys](#hotkeys)); create missing notes (from the `files.newNoteTemplate` note when set, its `{{date}}` and `{{time}}` filled in; a missing `.base` or `.canvas` link makes that file, empty), unresolved links dimmed; Follow Link and its tab and side variants also follow reference links and search a tag at the caret, as in Obsidian; a right-click on a link offers Edit Link and Copy Link (Copy URL for a web address), Create This Note for a missing note, and leaves out Format, and on a link to a file with nothing selected Cut, Copy, Paste and Insert | A plain click on a rendered link reveals its source instead of following it (BH-020, owner decision). Wikilinks and Markdown links dimmed when unresolved, in Live Preview, source mode and inside embeds; Obsidian 1.15.0 dims Markdown links only inside embeds and in Reading view, not in Live Preview (code read) |
| embeds | Bases (a `.base` embed or a `base` block: table, cards or list over every file of the vault, with card covers and Obsidian 1.16's values, functions, summaries and error messages). Notes, sections, blocks, images (with an inspector), audio, video, PDFs (`![[a.pdf]]` or `![alt](a.pdf)`; a `rect=` or `viewrect=` link shows that box of the page as a picture, as PDF++ does), and local HTML files, each as a card that opens it in VS Code's Integrated Browser (where the window has one; as text otherwise) (`![[page.html]]`, `![alt](page.html)`, an `html-embed` block); an image written `#invert` is inverted on dark themes, as in Obsidian 1.16 | An embed shows its source at the caret and stays drawn after it, as in Obsidian, except a fenced `html-embed` block, which shows its code alone; for an image that is what Obsidian 1.12 did (1.13+ keeps it rendered; owner request 2026-11-21). A PDF embed draws one page inline (`#page=`, `#height=`) with page buttons and an Open button for VSCodian PDF, not Obsidian's full PDF viewer, which stays in its own editor (DESIGN §1); remote media needs a trusted workspace. An HTML file is a card with Open (VS Code's Integrated Browser, where the window has one) and Open as Text, never the live page that Embed HTML, HTML Embed, Local HTML Embed and HTML Widget Embed draw in the note: VS Code serves a vault file only to its own webview documents, so a frame in the editor stayed blank (VS Code 1.147, 2026-11-22). Those plugins' syntax (`\|600x200`, `#height=`, `file:`) is read and its size ignored (docs/PARITY.md, "Community plugin compatibility"). A base has no search box, filter button, formula editor or export, draws 500 rows at a time, and does not list files under `node_modules` or hidden by `files.exclude` |
| onlineVideos | A tweet written as an image (`![](https://x.com/user/status/ID)`) is embedded in a trusted workspace as the tweet widget, in the VS Code theme and sized to its content; Restricted Mode shows a card with a button that opens the browser and loads nothing. The id is kept from when it carded video sites; its title is "Embedded tweets" | Matches Obsidian 1.15.0's tweet embed (code read), and measured working in VS Code 1.147. **YouTube is not embedded** though Obsidian embeds it: VS Code's webview sends no referrer and YouTube answers Error 153 (measured 2026-11-22). Spotify, SoundCloud, Vimeo, Hugging Face, npm and Bilibili cards were removed (Obsidian has none); their links are plain images |
| pagePreview | Mod-hover preview of notes, headings, blocks and attachments | External links are not previewed, as in Obsidian 1.15.0. No key: **Preview Link at Caret** in the Command Palette previews the link at the caret (Alt+Enter is Follow Link's) |
| tables | Spreadsheet-style table editing, selection, Markdown table clipboard, row and column commands and dragging | — |
| callouts | All callout types, nesting, folding: each callout opens as the note says (`-` closed) whenever the note loads, as in Obsidian, and a toggle lasts while the panel is open; a right-click edits a callout or changes its type, as in Obsidian (also a command, for the callout at the caret); PDF++'s `[!PDF|red]` takes the highlight's colour | Colours follow the VS Code theme; a toggle survives the callout re-rendering in the panel, where Obsidian's can reset |
| math | MathJax inline and block math. While you edit a `$$` formula, its source shows with the formula typeset again just after it, below it when the `$$` have their lines to themselves, as read in Obsidian 1.16.2; without focus it stays rendered | `vscodian.markdown.math.macros` supplies user macros (name → replacement); empty by default. Quoted display math keeps its preview below (Obsidian puts it inline in the quote); `$…$` gets no preview |
| diagrams | Mermaid | Theme follows VS Code light or dark; HTML labels off |
| codeBlocks | Prism highlighting and a Copy button | Languages without a loaded grammar stay plain |
| footnotes | References as superscript numbers in LaTeX paper style (an intentional departure from Obsidian), kept under selections, faint source only at the caret, hover previews, click to the definition, inline footnotes, Insert Footnote | Definitions stay editable text led by their number; no Reading view footnotes section (declined with Reading view, owner decision) |
| tasks | Clickable checkboxes in notes, embeds and callouts; checklist commands | Any status but a space is checked, like Obsidian's default theme; `- [ ] # Title` is drawn as a heading, not listed as one; `data-task` attributes let a snippet style custom statuses |
| tags | Tag rendering and search, **Tags** view in the VSCodian side bar with **Find Tag…**, and renaming or moving a tag across the vault (**Rename…**, F2, **Move to…**) | A clicked tag's notes are a quick pick, not a search pane |
| suggest | `[[`, `[[#`, `[[^`, `[[^^` and `#` completions; a picked block without an id gets one, as in Obsidian. With Use [[Wikilinks]] off a pick writes a Markdown link with Obsidian's text, the path in the New link format, and only what would break the link percent-encoded | At most 50 results |
| search | `query` blocks with Obsidian's search syntax; rows show where each term matched (lines, tasks, tags, properties), with counts and folding | No Dataview, no "Show more context". No search pane: VS Code's Find in Files searches the workspace, and the Tags view lists a tag's notes |
| outline | **Markdown Outline** in the VSCodian side bar and **Go to Heading…** (Ctrl+Shift+O); drag a heading to move its section | A section dropped on a heading goes before it (VS Code's tree has no drop position after a row; below the last row is the note's end); VSCodian’s tree shows plain heading titles. Explorer keeps its own Outline |
| projects | Open the shared resource map, project overviews, project maps and logs from the **Projects** view | Uses the [project folder layout](src/plugins/projects/README.md). Individual notes are reached through their maps |
| backlinks | **Backlinks** in the VSCodian side bar for the active note or PDF, with unlinked mentions (notes only) and a status bar count; for a PDF, each link's line shows its page and quoted passage | On by default, as in Obsidian; a Markdown link to a PDF counts when a click on it opens that PDF |
| outgoingLinks | **Forward Links** in the VSCodian side bar (Obsidian's Outgoing links) | On by default, as in Obsidian; one list of links in the order of the note (notes not created yet among them), then unlinked mentions, grouped by note |
| quickSwitcher | **Quick Switcher** over notes, aliases and unresolved links | No key binding (Mod+O is VS Code's Open File; see [Hotkeys](#hotkeys); the README shows how to bind it in notes); an empty query lists recently opened notes and attachments, then recently modified notes never opened here; in the switcher, Mod+Enter opens in a tab of its own, Mod+Alt+Enter to the side, Shift+Enter creates the typed name (Mod+Shift+Enter in a tab of its own), as in Obsidian; no bookmarks (VSCodian has none) |
| wordCount | Words and characters in the status bar | Counting rules are this extension's reading of Obsidian's |
| linkUpdates | Updates links when notes or folders are renamed in VS Code | Asks first by default (`prompt`, matching Obsidian's `alwaysUpdateLinks: false`), with a persistent **Always Update** (saved for the renamed file's workspace folder); `always` rewrites without asking, `never` leaves links untouched; **Rename Heading…** (palette, or the note's right-click menu on a heading line) updates links to a heading; editing a heading's text in the note does not, as in Obsidian |
| folding | Heading and list folding; a note's folds are kept for the note, so reopening it, a second panel and a reload show them, as Obsidian keeps folds per file; Fold All and Unfold All also collapse the note's Properties, as in Obsidian | Open panels keep their own folds; the note keeps those of the panel last folded in (Obsidian: the last changed or closed) |
| lineNumbers | Line numbers laid out like VS Code's gutter, following `editor.lineNumbers`; rendered blocks list all their source lines' numbers | On by default, a deliberate difference from Obsidian 1.15.0, where they are off |
| gitGutter | Git change bars (added, modified, deleted) beside the line numbers against HEAD or the index, through VS Code's git extension; click a bar for a rendered peek with Revert and Stage File; Alt+F5 / Shift+Alt+F5 move between changes | On by default |
| gitBlame | Quiet dim EOL authorship on the caret line in Live Preview (no wrap; hover shows full commit message), against the exact editor snapshot; You for matching Git identity | Off by default; works without change bars; uncommitted/unavailable lines hide |
| gitInline | Inline track changes over the git change bars' hunks: removed words struck through, added words tinted, one rendered ghost of the committed version above each changed table, code block or frontmatter, removed blocks with Restore; needs gitGutter | Off by default; Toggle Inline Git Changes |
| gitDiffEditor | A side-by-side diff of two versions of a note, both rendered: blocks aligned, changed words and lines marked, read-only left side; Open Rendered Git Diff, or replaces Source Control's Markdown text diffs when diffEditor is rendered | On; diffEditor setting (native by default) |
| indentGuides | Indentation guides | No active-guide highlight |
| stickyScroll | Pins ancestor headings while scrolling in Live Preview and Source; click to navigate | On by default; document-level headings only; up to five compact rows by default, limited to one third of the pane height |
| scrollAxisLock | A trackpad or wheel gesture that is nearly straight up and down, or sideways, scrolls the note, its tables, code and diagrams along that axis only; a diagonal one still pans freely. Follows `editor.scrollPredominantAxis` | On by default. Not in Obsidian. Decides once per gesture, momentum included; pinch and Ctrl, Cmd and Shift wheels are untouched; a locked gesture waits for the main thread per wheel event, as VS Code's editor does |
| spellcheck | The host's spellchecker | Languages and dictionaries are the host's (VS Code's Chromium spellchecker; on macOS the system's); no language setting, unlike Obsidian 1.15.0's per-device Spellcheck languages (DESIGN §15.3) |
| autoPair | Brackets, quotes and Markdown markers | — |
| smartLists | List continuation and exit | — |
| formatting | Bold, italics, strikethrough, highlight, code, comment, link, headings, lists, quote, line swaps (a list item moves with its children while Smart lists is on); line and insert commands act at every selection | Obsidian 1.15.0's default keys where VS Code and Cursor leave them free; see [Hotkeys](#hotkeys) |
| vim | Vim mode with `:w`, `:q`, `:u`, `:red` mapped to VS Code | Off by default |
| pasteHtml | Rich paste as Markdown | Images are not downloaded |
| agentBridge | **Copy Link for Agents** copies `@path#lines` and the quoted passage (the link alone for one over 1,000 characters), opening a chat only when the editor's own chat is the only agent or a target is set | Not an Obsidian feature. The separate Copy for Agent command was removed (plain Ctrl+C copies text). No public API |
| lookUp | macOS: **Look Up** in a note's right-click menu opens the word right-clicked (or the selected word) in the Dictionary app | macOS, VS Code and Cursor only, also in a remote window from a Mac; opens the Dictionary app, not the popover; not in the palette |
| attachments | Drop, paste, or HTML-paste images into `files.attachmentFolder` with Obsidian-style timestamp names and embeds | Import Asset / `assets.path` removed |
| scratch | **New Scratch Note** writes a temporary note in `scratch.folder` | No automatic filing |
| templates | **Insert Template** inserts a note from `templates.folder` at the caret, expanding `{{title}}`, `{{date}}`, `{{time}}` and `{{date:FORMAT}}` in any case, as Obsidian does; **Insert Current Date** and **Insert Current Time** write the date or time in `templates.dateFormat` / `templates.timeFormat` at the caret (no keys, as in Obsidian) | Names and weeks are English; time zone names and years of five or six digits are not written; VSCodian's editor only |
| marp | Detects `marp: true` and bridges to VS Code preview and Marp export | Slide widgets and Marp themes are not drawn here |
| markers | Badges and actions that other extensions place on source ranges | Plain text only; at most 1,000 per plugin per editor |
| graph | **Open Vault Graph**: a vault's notes, canvases and bases as a directed graph in a panel, global or local, filtered by type, tag, folder, text, existing files only and orphans; links to notes that do not exist yet are faint dots, and a click creates them. **Local Graph** pane in the VSCodian container: the active note's neighbourhood, with Obsidian's Filters (search, tags, attachments, existing files only, orphans, depth 1–5, incoming, outgoing and neighbor links) | Hard caps (20,000 dots, 100,000 lines); a larger graph is refused, not sampled; no 3D view; the pane has no Groups, Display, Forces or Animate |
| settings | Open Settings, Change Setting… (any contributed setting, edited by type), and commands to set the note font size and toggle line numbers, readable line width, Mermaid, inline title and Vim | Same keys as the Settings UI, no state of its own. Obsidian 1.15.0 has commands only for line numbers, readable line length, spellcheck, the font size and opening Settings; the others are VSCodian's |

## Hotkeys

Obsidian 1.15.0's default editor hotkeys (read from its shipped code; DESIGN
§14) are bound where neither VS Code nor Cursor has a default on the key while
a note has focus (owner decision, 2026-11-21). Each is scoped to the focused
VSCodian editor (`activeCustomEditorId == 'vscodian.markdown.editor'` and
`vscodian.markdown.editorFocus`), so it never shadows a key elsewhere in the
window. Mod is Ctrl on Windows and Linux, Cmd on macOS.

| Key | Command |
| --- | --- |
| Mod+B, Mod+I | Toggle Bold, Toggle Italics |
| Mod+K | Insert Link (not in Cursor) |
| Mod+/ | Toggle Comment |
| Mod+L | Toggle Checklist Status (not in Cursor) |
| Mod+; | Add File Property |
| Alt+Enter | Follow Link (here) |
| Mod+Enter | Open Link in New Tab (a tab of its own in the same group; the note stays open) |
| Mod+Alt+Enter | Open Link to Side |
| Mod+F; Mod+H, or Mod+Alt+F on macOS | Find; Replace (the editor's own keys) |

Left unbound, because the key already does something here:

| Key | Obsidian 1.15.0 | Here instead |
| --- | --- | --- |
| Mod+D | Delete paragraph | VS Code's Add Selection to Next Find Match, which the note does too |
| Mod+E | Toggle Reading view | VSCodian's Toggle Text Editor (there is no Reading view) |
| Mod+O | Open quick switcher | VS Code's (and Cursor's) Open File |
| Mod+K in Cursor | Insert link | Cursor's inline edit, through the Cursor bridge |
| Mod+L in Cursor | Toggle checkbox status | Cursor's chat, through the Cursor bridge |

Inside the quick switcher's list, its own Obsidian keys apply: Mod+Enter
(open in a tab of its own), Mod+Alt+Enter (to the side), Shift+Enter (create
the typed name) and Mod+Shift+Enter (create it in a tab of its own). They are
bound only while the switcher is open (`inQuickOpen` and
`vscodian.markdown.quickSwitcherOpen`), so the note's Mod+Enter and VS Code's
other quick picks are untouched.

The link keys follow what the caret is on, as Obsidian's commands do: a
link, a reference link or a tag (which searches). A click places links the
same way: Mod-click opens a new tab, Mod+Alt-click the side, a middle click a
new tab; a plain click on a rendered link reveals its source (BH-020), where
Obsidian follows it.

Page Preview has no key since 2026-11-21 (owner decision): Alt+Enter, which
previewed the link at the caret, is Follow Link's, as in Obsidian. A preview
opens on a Mod-hover, or for the link at the caret with **Preview Link at
Caret** in the Command Palette.

Mod+Alt+Shift+Enter (open link in a new window) has no VSCodian command.
Delete Paragraph, Preview Link at Caret and the Quick Switcher are in the
command palette and can be given keys in VS Code's Keyboard Shortcuts.
Mod+Alt+0…6 (Set Heading) and Mod+Alt+Up/Down (more carets) are VSCodian's
own; Obsidian binds no key to those commands.

## VSCodian

- **Manage Plugins**, **Show Plugin Status** and **Use VSCodian
  for Markdown in This Workspace**.
- A **VSCodian** log output channel;
  `vscodian.markdown.debug.logging` adds debug lines from host and webview.
- Untrusted workspaces: no remote images, media or frames, and no external
  code block processors.

## API

API v1 (see [API.md](API.md)): editors, selections, agent references,
vault metadata and backlinks, the plugin catalog and states, and external
plugins with markers, actions, link handlers and code block processors.
Webview-side plugins from other extensions are not in v1.

## Not implemented

- Reading view, canvas, bookmarks, publish and sync.
- Obsidian community plugins and themes. Plugins for VSCodian are VS Code
  extensions on its API (AGENT.md); the in-note Obsidian plugin runtime was
  removed by the owner for its cost.
  Colours follow the VS Code theme. CSS snippets are supported: those
  `.obsidian/appearance.json` enables load from `.obsidian/snippets/`.
- Performance measurement against DESIGN §20.
