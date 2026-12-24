# VSCodian user guide

[Quick start](../README.md#install) · [Settings](#settings) · [Compatibility](#differences-from-obsidian)

## Features

The recordings below were made with Lumière, before the extension became VSCodian.

### Writing

![Typing a note in Live Preview, with the Outline view in the VSCodian side bar beside it: headings, bold text, inline math, a wikilink from the link suggestions, a callout and a task render as you type; the outline nests the sections, opens the one the caret is in and folds the one it left; moving the caret back into the paragraph shows its bold markers again.](https://raw.githubusercontent.com/t04dJ14n9/VSCodian/main/docs/media/markdown-live-preview.gif)

- **Live Preview.** Formatting renders in place and its syntax shows only
  around the caret or selection. **Toggle Live Preview/Source Mode** (or the
  `vscodian.markdown.editor.defaultMode` setting) switches a note to Source
  mode. VS Code keeps the text, saving and undo; a note saves two seconds
  after your last edit while it is open in VSCodian, as in Obsidian.
- **Obsidian's Markdown.** Wikilinks, embeds, callouts, tags, `==highlights==`
  (including coloured ones), `%%comments%%`, footnotes, math, block ids and
  task lists, parsed by one grammar shared by the editor, the index and the
  renderers.
- **Rich blocks.** Tables you edit as a grid (cell selection, row and column
  commands, sorting, spreadsheet paste), foldable and nested callouts, MathJax,
  Mermaid diagrams (following the VS Code theme), and code blocks with syntax
  highlighting and a Copy button.
- **Properties.** An editor for a note's front matter with typed fields:
  text, list, number, checkbox, date, date and time, tags and aliases. Dates
  are typed part by part or picked from a calendar, in the format you choose.
- **Obsidian's editing keys.** While a note has focus, Ctrl/Cmd+B, I, K
  (insert link), `/` (comment), L (checklist) and `;` (add property) do what
  they do in Obsidian; in Cursor, K and L open its Edit and Chat instead.
  Also smart lists, paired brackets, heading and formatting commands, extra
  carets, an in-note find and replace bar, rich-text paste as Markdown, and an
  optional Vim mode (off by default).
- **Attachments, templates and scratch notes.** Dropped or pasted images are
  saved into your attachment folder with Obsidian-style names and linked;
  **Insert Template** reads a templates folder; **New Scratch Note** makes a
  temporary note.
- **Layout.** Line numbers, folding of headings and lists (kept per
  note), sticky parent headings, indentation guides, a note font size you set
  apart from the code editor's, and the host's spellchecker.

### Linking and navigation

![A note with its Backlinks and Forward Links in the VSCodian side bar: Ctrl-hovering a wikilink previews the linked note, and its Open button opens it, with that note's links.](https://raw.githubusercontent.com/t04dJ14n9/VSCodian/main/docs/media/markdown-links.gif)

- **Links like a vault's.** `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`
  and `[[Note#^block]]` resolve by Obsidian's rules (case-insensitive, `.md`
  optional, `./` and `../` from the note's folder, other paths from the vault
  root). Links to notes that do not exist yet are dimmed, and following one
  creates the note.
- **Suggestions as you type** for notes, aliases, headings, blocks, tags and
  the sections of a PDF (`[[paper.pdf#`). The `[[` suggestions also work in
  VS Code's own text editor.
- **Following.** Alt+Enter follows the link at the caret, Ctrl/Cmd+Enter
  opens it in a new tab and Ctrl/Cmd+Alt+Enter beside; Ctrl/Cmd-click and a
  middle click open a new tab. Ctrl/Cmd-hover previews the target. Scroll to read the full section, or choose **Show full preview**. For plain hover, enable `vscodian.markdown.pagePreview.hoverWithoutModifier`. **Go Back
  in Note** and **Go Forward in Note** return to the last places you jumped
  from.
- **On a link.** Right-click it for **Edit Link** and **Copy Link** (a new
  link to the same note or file), or **Copy URL** for a web address.
- **Renames update links.** Rename or move a note or attachment in VS Code
  and links to it are rewritten in other notes (it asks first by default;
  `vscodian.markdown.linkUpdates.mode` changes that). **Rename Heading…**
  updates links to a heading.
- **Vault tools.** A **Quick Switcher** over notes, aliases and unresolved
  links; **Markdown Outline** and **Go to Heading…** (Ctrl/Cmd+Shift+O) in
  VSCodian's own side bar, where you can drag a heading to move its section; a
  **Tags** view, where a tag can be renamed or moved across the vault; `query` blocks, with Obsidian's search syntax, that show live
  results in a note; **Open Vault Graph**, global or local.
- **Backlinks and Forward Links** views in VSCodian's side bar, with unlinked
  mentions (Forward Links is Obsidian's Outgoing links; it lists the note's
  links in the order written, notes not created yet among them, and for a link
  to a page of a PDF the page and the quoted passage). Both are on by
  default, as in Obsidian; turn off `vscodian.markdown.plugins.backlinks.enabled`
  and `vscodian.markdown.plugins.outgoingLinks.enabled` to hide them. Backlinks
  follows the note or the PDF in front: for a PDF it lists the notes that link
  to it, each line naming the link's page and passage.

### Projects

Open your vault folder in VS Code or Cursor, then run **View: Show VSCodian**.
The **Projects** view gives you a short list of starting points. Use **Resources**
for a topic that spans projects, or expand a project to see its own files.

| Choose | Opens |
| --- | --- |
| Resources | `resources/moc.md` |
| Overview | `projects/<name>/overview.md` |
| Map | `projects/<name>/moc.md` |
| Tasks, Todo, Log, Decisions, Facts | The corresponding `tasks.md`, `todo.md`, `log.md`, `decisions.md` or `facts.md` in that project |

**Archives** groups projects under `archives/<name>/`. Only files that exist
appear. The tree leaves out generated indexes and the contents of `notes/`.
For example, open a project’s **Map**, pick **Networking** in [Outline](#outline),
then follow a link to the full note. To search across files, use Quick Switcher.

[VSCodian reads the same layout as llm-wiki-para](https://github.com/t04dJ14n9/llm-wiki-para).
The tree works from local vault paths. You can use it without installing an
agent or running a script. Turn off `vscodian.markdown.plugins.projects.enabled`
to hide the view.

### Outline

With a note open in VSCodian, run **View: Show VSCodian**. Its **Outline**
uses indentation for heading levels and keeps literal hashes in the title.
The heading `### #42 Routing` appears as **#42 Routing**. Toggle the view
from the editor with **Ctrl+Alt+O** (**Ctrl+Cmd+O** on macOS).

VS Code's built-in Outline in Explorer includes Markdown heading markers.
To keep the VSCodian tree beside your files, follow these steps.

1. In Explorer, right-click the built-in **Outline** header and choose **Hide 'Outline'**.
2. Run **View: Move View** and choose **Outline** under **VSCodian**.
3. Choose **Explorer** as the destination.

### Embeds

- Notes, headings and block ids (`![[Note#Heading]]`, `![[Note#^id]]`).
- Images (with sizes, keyboard resizing and a viewer), audio and video.
- PDFs: one page inline (`![[paper.pdf#page=3]]`) with page buttons and an
  Open button that opens the PDF in VSCodian PDF.
- Obsidian Bases files (`![[tasks.base]]`) as table, card or list views of
  the vault's files.
- Tweets written as images (`![](https://x.com/user/status/ID)`), in a
  trusted workspace.
- A local HTML file is shown as a card whose Open button opens the page in
  VS Code's Integrated Browser.

### Your vault as it is

- A folder with `.obsidian/` is a vault; without one, the workspace folder is.
  VSCodian reads the vault's `.obsidian` settings for link format, new-note and
  attachment folders, excluded files, property types, templates and the
  enabled CSS snippets. A value you set in VS Code wins over the vault's.
- One index of the vault (headings, blocks, links, tags, properties) is built
  in a worker thread and saved in workspace storage, so a reopened window
  starts warm.
- Git: change bars beside the line numbers against `HEAD` or the index (on by
  default, for a file in a Git repository). Clicking a bar opens a peek with
  the hunk's unified diff and **Revert**; Alt+F5 and Shift+Alt+F5 move between
  changes. There is no hunk staging. **Open Rendered Git Diff** shows two
  versions of a note rendered side by side, and setting
  `vscodian.markdown.gitDiffEditor.diffEditor` to `rendered` makes Source
  Control and the Timeline use it. Inline track changes and the author of the
  caret line are available but off by default.

### PDF

![Reading a paper: scrolling with dark paper, jumping to a section from the Outline view, zooming, switching to two-page spreads and to normal page colours.](https://raw.githubusercontent.com/t04dJ14n9/VSCodian/main/docs/media/pdf-reader.gif)

The paper in these recordings is [YaRN](https://arxiv.org/abs/2309.00071v3)
(Peng et al., CC BY 4.0), annotated in the
[sample vault](https://github.com/t04dJ14n9/lumiere-sample-vault).

- **A reader built on [EmbedPDF](https://www.embedpdf.com/)** and the PDFium
  engine, running in a worker. Single pages or two-page spreads, continuous
  or page-by-page, vertical or horizontal, zoom and fit, find, internal and
  web links. Page, zoom and view controls sit in the status bar and the
  editor's title bar.
- **Bookmarks as an outline** in VSCodian's side bar, following the page you read.
- **A side panel in the viewer.** Thumbnails, the outline and
  the annotations in a panel that goes with the PDF, so a PDF in a floating
  window still has them (**VSCodian PDF: Toggle Side Panel**).
- **Annotations.** Select text and right-click for Highlight, Underline,
  Strikeout, Squiggly or a highlight with a note written in Markdown. Marks
  are kept as EmbedPDF annotation bundles (`embedpdf/annotations`) in
  `.vscodian/pdf-annotations/<sha256>.json`, named by the PDF’s SHA-256.
  The PDF changes only if you run **Save Annotations into This PDF**.
- **Highlights from your notes.** A note's link to a passage, a box or an
  annotation of a PDF highlights it there, in the link's color, whether
  VSCodian, Obsidian or its PDF++ plugin wrote the link. Rest the pointer on a
  highlight to read what your notes say about it; click it to go to the note.
  VSCodian's **Backlinks** view lists every note that links to the PDF in
  front, links to a page alone included.
- **Previews of links in the PDF.** Rest the pointer on a citation or
  "Figure 3" to see the reference or the figure without leaving the page.
- **Reloads in place.** When a paper is rebuilt on disk, the reader comes back
  at the same page and zoom.
- Dark paper that follows the theme, Zen mode, and macOS Look Up.

### Agents

![Selecting a sentence in the paper and choosing Copy Link for Agents from its context menu, then pasting into a note beside it: an @path#page=1 link and the quoted passage.](https://raw.githubusercontent.com/t04dJ14n9/VSCodian/main/docs/media/pdf-copy-link.gif)

- **Copy Link for Agents.** In a note it copies an `@notes/a.md#12-18` link to
  the selected lines and the passage quoted under it (a note with unsaved
  changes asks to save first, so the lines match the file). In a PDF it copies
  `@papers/a.pdf#page=3` and the selected text. A selection over 1,000
  characters is not quoted: only the link is copied, and a PDF's then names
  the passage by its first and last words. Both formats are defined once in
  [packages/agents](../packages/agents/docs/agent-handoff-format.md).
- **Copy Link for Notes.** It copies the selection quoted with
  `>` and a Markdown link a note can follow, `[Note, lines 12-18](/notes/Note.md#L12-L18)`
  for a note, `[p. 4](/papers/attention.pdf#page=4)` for a PDF. It sits right
  after Copy Link for Agents, only copies, and works with the agent bridge off.
  A PDF's link also names the selected text, so the passage is highlighted, in
  Obsidian with PDF++ too; **Copy Link for Notes in Color** picks its color.
- **Add Quote to Note** (Ctrl+Alt+Enter, on a Mac Ctrl+Cmd+Enter) puts a PDF's
  selected text and its link straight into the note you used last, ready for
  your comment.
- **Straight into the chat, if you want it.** For notes,
  `vscodian.markdown.copyLinkForAgent.target` sends the copied text to Cursor's
  chat, VS Code's chat, Claude Code or Codex. The default, `auto`, opens a
  chat only when the editor's own chat is the only agent installed, because an
  extension cannot see which agent you use. A PDF's Copy Link for Agents only copies.
- **Open Copied Agent Reference** opens the lines that the `@path#lines`
  reference on your clipboard names, and the PDF's **Open Location…** opens
  the page, box or passage that a pasted locator or link names.
- **IDE context.** **Copy IDE Context** and **Send IDE Context to Agent…**
  build a packet (the active note or PDF, the selection, open tabs,
  diagnostics) for Claude Code and Codex.
- **Cursor.** In Cursor, Cmd/Ctrl+L and Cmd/Ctrl+K in a note open Chat and Edit
  on the selection.
- **PDF selection over MCP** (experimental, off by default): a local server
  that lets an agent ask for the PDF selection. Run **VSCodian PDF: Copy MCP Setup for
  Claude Code / Codex…** to connect.
- **A public API (v1)** for other VS Code extensions: markers, actions, link
  handlers and code block renderers ([packages/markdown/API.md](../packages/markdown/API.md)).

## In Cursor

Cursor has its own Markdown editor, with a **Preview | Markdown** switch in
the editor's corner. Once VSCodian is the workspace's Markdown editor, notes
that Cursor opens in its text editor come back to VSCodian, while diffs, Git
views and anything you open with **Open as Text** stay as they are
(`vscodian.markdown.editor.reclaimTextEditor`). Cursor keeps most extension
buttons in the editor's **…** menu, so the PDF reader's page and zoom controls
live in the status bar.

## Settings

Markdown settings start with `vscodian.markdown.` and PDF settings with
`vscodian.pdf.`, and each product has its own commands. **VSCodian: Open
Settings** opens VS Code's Settings editor filtered to the Markdown settings,
and **VSCodian PDF: Open Settings** to the PDF ones. **VSCodian: Change Setting…** and
**VSCodian PDF: Change Setting…** list that product's settings in the Command Palette,
grouped, and edit the one you pick by its type (a list or
an object opens the Settings editor on that setting). In the Settings editor
the Markdown settings are in sections: Editor, Links and files, Properties,
Lists and formatting, Views and side bar, Embeds, diagrams and math, Git,
Agents, and Plugin switches.

- **Every feature is a plugin you can switch off:**
  `vscodian.markdown.plugins.<id>.enabled`, for example `tables`, `graph` or
  `vim`. **Manage Plugins** opens Settings on those switches and **Show Plugin
  Status** lists the active note's plugins with their state.
  `vscodian.markdown.preset` set to `minimal` loads only the core
  plugins, so notes open in Source mode.
- **Three editor defaults differ from Obsidian's on purpose.** Readable line
  length is off (`vscodian.markdown.editor.readableLineLength`), the inline
  title is off (`vscodian.markdown.plugins.inlineTitle.enabled`) and line
  numbers are on (they follow `editor.lineNumbers`). Turn the first two on and
  line numbers off for Obsidian's look.
- **Other settings you will meet first:**
  `vscodian.markdown.editor.fontSize` and `.lineHeight`,
  `vscodian.markdown.links.useWikilinks` and `.newLinkFormat`,
  `vscodian.markdown.files.attachmentFolder`, `.newNoteFolder` and
  `.newNoteTemplate`, and
  `vscodian.pdf.view.*` for the reader's default zoom, layout and scrolling.
- Off by default: Vim, inline git changes, git blame and, in the PDF reader,
  the Select Region tool (`vscodian.pdf.regions.enabled`).

## Differences from Obsidian

VSCodian follows Obsidian 1.16 as its behaviour reference and never copies its
code, styles or assets. What it does not do, or does differently, on purpose
or not yet:

- **No Reading view.** A note is either in Live Preview or in Source mode.
  Ctrl/Cmd+E switches between VSCodian and VS Code's own text editor, in both
  directions, instead of toggling Reading view.
- **HTML pages are not drawn in a note.** An embedded or linked `.html` file
  opens in VS Code's Integrated Browser where the window has one, and as text
  in Restricted Mode, in Cursor and in older VS Code. The embed is a card with
  Open and Open as Text, because VS Code does not serve a vault file to a
  frame inside a webview.
- **A plain click on a rendered link reveals its source** rather than
  following it. Ctrl/Cmd-click or Alt+Enter follows it.
- **Embeds that differ.** A PDF embed shows one page, not Obsidian's whole
  viewer; YouTube links are not embedded (VS Code's webview sends no referrer,
  and YouTube answers Error 153).
- **Native views, not panes.** The outline, backlinks and tags are views
  of VSCodian's own activity-bar container, which is always there and never
  changes the Explorer. There is no search pane (VS Code's Find in Files searches the
  workspace) and no Dataview. The graph refuses more than 20,000 dots (notes and
  missing notes) or 100,000 links instead of sampling them, the Local Graph pane
  more than 2,000 dots or 20,000 links, and there is no 3D view.
- **Footnote references** are superscript numbers in the paper style, not
  Obsidian's.
- **Not implemented:** Reading view, Canvas, bookmarks, Publish and Sync.
- **No community plugins or themes.** Colours follow the VS Code theme and the
  `.obsidian` CSS snippets you have enabled load. Extensions to VSCodian are VS
  Code extensions that use its API.
- **Keys.** Obsidian's Ctrl/Cmd+O (quick switcher) and Ctrl/Cmd+D (delete
  paragraph) are left to VS Code, and Ctrl/Cmd+K and L in Cursor stay
  Cursor's. The quick switcher and Delete Paragraph are in the Command Palette
  for you to bind. The full list is in
  [packages/markdown/CAPABILITIES.md](../packages/markdown/CAPABILITIES.md#hotkeys).
- **Git and virtual workspaces.** Change bars, blame and rendered diffs need a
  repository on disk. Notes and PDFs still open and save through VS Code's file
  system in a virtual workspace.

Every row of the comparison, with how it was checked and on which Obsidian
version, is in [packages/markdown/docs/PARITY.md](../packages/markdown/docs/PARITY.md).
Automated checks do not establish visual parity, and many rows there are
marked as not yet compared by hand.
