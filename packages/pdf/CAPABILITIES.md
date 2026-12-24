# Capabilities (VSCodian PDF)

What VSCodian PDF does, plugin by plugin. Details live in each plugin folder and
in [README.md](README.md). Highlight **store** is vault Markdown (Chrome
`#page=` + `:~:text=`, so `#page=3:~:text=…`).

## Core

| Plugin | What it does | Notes |
| --- | --- | --- |
| pdf | Custom editor, panels, Open Location, native links, **Copy Link for Notes** → clipboard quote and Markdown page link | Tracks editors per panel; clipboard only, needs the PDF in a workspace folder |
| agentBridge | **Copy Link for Agents** → clipboard `@` locator and quote (a long selection: the locator alone); MCP bridge (opt-in) | Clipboard only — does not open agent chat |
| ideContext | IDE Context delivery of a selection | Separate from Copy Link for Agents |
| pdfAnnotations | Context menu on selected text: Highlight, Underline, Strikeout, Squiggly (side by side), Highlight with Note; on a mark: Edit Note…, Change Color ▸, Delete Annotation. A mark's note shows in a hover card as Markdown and is written in it (`webview/note-card.tsx`). Kept in `<annotations.folder>/<sha256>.json` (default `.vscodian/pdf-annotations`); Save Annotations into This PDF, Export Annotated Copy… | The PDF is written only by Save into This PDF, never under `annotations.protectedFolders` |
| pdfBacklinks | Vault Markdown index → backlink overlays on open PDF; hovering one shows what the notes say there (`webview/backlink-card.tsx`), from a window of each note's live text (`previewNote`, the same trust check as opening it) | Paints every place a link names: `:~:text=`, `selection=`, `annotation=`, `rect=`, `viewrect=`. PDF.js 5.3 is loaded for `selection=` and `annotation=` only when such a link is on a mounted page or followed. Reads the PDF's vault index through `pdfVaults`, starting it after the viewer's first page. A PDF the index does not list has none. One push per burst. VSCodian's Backlinks view lists the PDF's notes too, reading each link's page and passage with this package's reader (`readPdfLinkFragment`, provided as `pdfLinkFragments`). |
| pdfRegions | Empty-page / Select Region + optional `viewrect=` in the Copy Link for Agents locator | **Off by default** (`vscodian.pdf.regions.enabled`) |
| pdfOutline | PDF bookmarks in the one Outline of the VSCodian side bar + Follow Cursor | Accordion like the Markdown outline |
| (pdf) | **VSCodian PDF: Toggle Side Panel**, in the right-click menu too, and its editor title button: a panel inside the viewer (Thumbnails, Outline, Annotations) that goes with the PDF into a floating window | Hidden at first; state per editor, the last choice starts the next (`vscodian.pdf.sidePanel`); no default key. The native PDF Outline is unchanged. Its foot repeats the status bar's controls (`panelControl` message, an allowlist, run for the sender's own panel) unless the toolbar mode is `none` |
| (pdf) | Resting the pointer on a link inside the PDF shows its destination in a card: a crop of the page with its number (`webview/link-peek.tsx`, `shared/link-peek.ts`) | Drawn in the viewer by the page renderer; no text is guessed, nothing is fetched. Web links have none |
| pdfHistory | In-memory Back / Forward for deliberate jumps | |
| pdfToolbar | Status bar controls | |
| pdfSettings | VSCodian PDF: Open Settings / Change Setting… | |
| pdfZen | Enter / Exit Zen Mode | |
| pdfLookUp | macOS Look Up (force-click / three-finger) | Follows the OS the viewer runs on, so also in a remote window from a Mac |

## Product rules (locked)

- Copy Link for Agents: `@path#page=N`, then the quoted text when text is selected, then a newline; the locator alone otherwise. A selection over 1,000 characters is not quoted: its locators alone, a text selection's or text mark's naming the passage (`#page=N:~:text=start,end`, and no `viewrect=` then). Never PDF++ `selection=`, never RFC `search=`. `viewrect=` only when regions are enabled.
- Copy Link for Notes: the quoted text when text is selected, a blank line, then `[p. N](/path.pdf#page=N)` (a leading `/`, the path in the PDF's workspace folder), then a newline; the link alone otherwise. One link per selected page; `viewrect=` only when regions are enabled, and not on a text mark whose link names its passage. A text selection's link, and the link of a right-clicked text mark, ends in `:~:text=…` (`#page=N:~:text=…`) naming that page's part of the passage, whole when it is short and `start,end` when it is long, so a click opens the PDF at the passage (scrolled to and flashed) and the PDF paints it where the note links to it; a page whose text cannot be read is linked by the page alone. Never sent to an agent chat.
- Passage highlights = Markdown links in notes; overlays ignore Del/Backspace.
- No Annotate mode or button: marks are made and changed from the webview context menu only (`webview/mark-menu.ts`), and only VSCodian's own marks answer it; the reading tool never selects, moves or deletes one.
- A mark's note is Markdown, rendered with raw HTML and images off and only web and mail links (`shared/mark-note.ts`); it opens through the `openExternal` message, which the host checks again. Notes are written in the viewer's card, not in a VS Code prompt, so every host gets the same editor.
- Marks are kept outside the PDF, by its SHA-256; the PDF's bytes never change unless the reader runs Save Annotations into This PDF (refused in protected folders).
- The engine is EmbedPDF 3 (one Stage lays out, scrolls and zooms the pages). The annotation file is an EmbedPDF bundle (`embedpdf/annotations`). Dark paper (`pageColors` dark) is drawn by the engine: EmbedPDF's host runs with VSCodian's page reader, which renders each dark page twice and inverts its lightness, keeping pictures as authored (`docs/embedpdf-page-colors-patch.md`).
