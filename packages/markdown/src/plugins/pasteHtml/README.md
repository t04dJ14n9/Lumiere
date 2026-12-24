# HTML paste

Converts rich clipboard content into Markdown, like Obsidian's Auto convert HTML
setting. It works in the note editor and focused table cell editors.

## How it works

A capture listener finds the focused CodeMirror view, bypasses plain-text paste,
literal code, copies from a VS Code or Cursor editor (their HTML is only
syntax highlighting), copies of table cells or cell text made here (marked in
their HTML) and table cells copied in Obsidian, whose plain text is pasted,
then runs the awaited `paste/transform` pipeline. HTML is
sanitized before conversion. Turndown handles ordinary blocks and literal escaping;
custom rules preserve tables, tasks, wiki references, math, callouts, `<pre>`
code, the bold, italic and strikethrough office suites set in CSS (Google Docs) and Word's
list paragraphs. The paste
applies only if the view, document and selection are still current.

The note's right-click menu has **Paste as plain text** beside VS Code's Paste,
as Obsidian's does: it inserts the clipboard's text with no conversion.

## Files

- `manifest.ts`: default enablement.
- `api.ts`: typed paste data and transform event.
- `conversion.ts`: conversion setup and semantic rules.
- `special.ts`: math, callout, table and `<pre>` code-block conversion.
- `office.ts`: bold, italic and strikethrough set in CSS, Google Docs' not-bold wrapper, and Word's list paragraphs as list items.
- `links.ts`: wiki/media destinations and unsafe-scheme filtering.
- `paste.ts`: code-context guard, and the slow paste.
- `../../webview/ui/slow-insert.ts`: placing a slow paste through the edits made meanwhile.
- `paste-plain.ts`: the note menu's Paste as plain text.
- `paste-plain.test.ts`: carets, line endings and read-only notes.
- `webview.ts`: sanitization, focused-view routing and listener lifecycle.

## Services, events and settings

Injects `editor` and `commands`; provides no service. Emits and listens to the awaited
`paste/transform` pipeline; queries `editor/projectSelection` to preserve grid
paste, and `paste/claim` so a table takes a paste that fills cells. `vscodian.markdown.plugins.pasteHtml.enabled` defaults to true. **Paste as Plain Text**
is in the note menu only, with no key.

## Limits and differences from Obsidian

The Markdown is written as Obsidian writes it, measured by pasting the same
HTML into both: `_italic_`, `- item` and `1. item` with one space and nested
lines four spaces in, `---` rules, compact tables with the `align` attribute's
alignment, link and image titles, and `%20` and `\(` `\)` in addresses. One
deliberate difference: Markdown characters in the copied text are escaped
(`\*`, `\_`, `\[`, `1\.`), so the note shows what was copied. Obsidian leaves
them, so `*a*` from a web page turns italic and `[[1]](#cite)` becomes a
wikilink.

A paste over selected table cells is the tables plugin's; HTML conversion applies
there and in a focused cell, where a table in it fills cells. Menu paste receives plain text from VS Code's clipboard API. After
conversion, the attachments plugin downloads or decodes remote and data-URI
images, saves them under `files.attachmentFolder`, and rewrites embeds; failed
images stay as in the pasted Markdown. Shift+Mod+V, code and property inputs
keep their native behavior. A paste whose transforms take a while (images can
import for up to 45 s) is not lost to typing meanwhile, since the host has
already saved its files: it goes where it was made, mapped through the edits
since (`pasteEditTracker` reports them exactly; a table cell's editor, which
lacks it, is compared instead), before text typed at that caret, and replaces
the selection it was made over only if that is untouched. The reader's caret
stays where it is. A view that has closed gets nothing.
