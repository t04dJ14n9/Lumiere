# Footnotes

Footnotes in LaTeX paper style, a deliberate departure from Obsidian's Live
Preview: a reference (`[^1]`, `[^note]` or an inline `^[text]`) shows as a
superscript number in the text colour, numbered in order of first reference
(named labels too; a repeated reference reuses its number), in Live Preview
and inside rendered blocks. An inline `^[text]` keeps its body visible after
the number (brackets hide; Obsidian shows the whole `^[text]` as superscript).
Selections, Ctrl+A included, keep it rendered; only a caret inside its source,
in a focused note (or a match the find bar highlights, as Obsidian's search
highlight reveals), shows the faint `[^label]` for editing. Hovering or focusing it previews the
footnote; clicking jumps to the definition (an inline footnote puts the caret
in itself). A definition shows the same number before its text, set a little
smaller; a selection touching its marker (`[` to `:`) shows the faint
`[^label]:` source, as in Obsidian. Insert Footnote adds a reference and definition in one edit.

## How it works

A per-document footnote registry (`markdown/metadata/footnote-extract.ts`,
shared with the note's metadata, never the whole metadata) supplies
numbering, definitions and reference ranges. While a large note is still
parsing, references are numbered from Live Preview's partial tree (a number
depends only on the references before it) rather than a parse of the whole
note; `carry.ts` moves the registry to the next document version through a
plain edit that touches no footnote. Once parsing is complete, structural
edits re-read the changed blocks and resolve references in document order.
A definition continuing across the boundary falls back to a full extraction. In a note without `[^`, an edit reads only its own lines to see
whether it wrote one (`marker-presence.ts`), so rendered blocks are
re-rendered for a changed footnote without reading the note per keystroke. The
markdown dialect claims `[^label]:` lines before CommonMark link-reference
definitions, so a body that is only a link or URL still parses as a
paragraph with FootnoteRef (and Link / WikiLink) for Live Preview. The
inline renderer replaces each reference with a numbered widget unless a caret
(an empty selection) is inside its source, where it marks the source faint
(`md-syntax-mark`). It marks definition lines (`mw-footnote-def`,
`is-continued` for indented lines) and replaces a definition's `[^label]: `
with its number (`mw-footnote-number`), or marks the marker
(`mw-footnote-marker`) while a selection touches the marker. Inline widgets and
references inside rendered blocks mount the same accessible control.
Render preprocessing resolves references against the owning note and substitutes
opaque placeholders; postprocessing mounts controls with pass-owned cleanup.
Changing definitions invalidates rendered blocks. Plugin disposal removes all
remaining references, render passes, listeners and commands.

Insert Footnote works as in Obsidian 1.16.2: the reference goes at the caret,
or after the selected text, with the caret after it, and the definition at the
end of the note,
one blank line after the text (including when the caret is at EOF on trailing
blanks — those blanks stay before the reference), and a popover under the
reference edits the definition: what is typed goes there, Enter continues it
on an indented line, and Escape or a click elsewhere closes it, back at the
reference (`definition-popover.ts`).
While a table cell is being edited the command does nothing.
On an ATX or Setext heading, the reference goes in a new paragraph after the
whole heading so its text and outline entry stay intact.

## Files

- `manifest.ts`: feature identity and Insert Footnote contribution.
- `webview.ts`: named invalidation, renderer and command registrations.
- `inline.ts`: the Live Preview renderer for references and definitions.
- `carry.ts`: carries the registry through edits that cannot change it.
- `marker-presence.ts`: whether a note holds `[^`, read once and then only
  where edits change it; `marker-presence.test.ts` covers it.
- `preprocess.ts`: pure reference resolution and placeholder substitution.
- `adjacent.ts` / `adjacent.test.ts`: whether a reference directly follows another (`[^30][^31]`), so it is drawn after a comma.
- `render-references.ts`: pass reference registry and mounted-control lifetime.
- `reference-widget.ts`: reference widget, its number, and the hover/focus
  preview control.
- `edit.ts`: insertion with an unused definition label.
- `footnotes.test.ts`: insertion unit coverage.
- `preprocess.test.ts`: owning-note numbering, missing and repeated references.
- `../../../test/unit/footnotes/inline.test.ts`: reference and definition
  numbers, the caret inside a reference, selections, definition markers.
- `../../webview/ui/popover-position.ts` (shared with git blame): places the
  fixed hover preview inside the webview (moves it left at the right edge,
  opens it above near the bottom); unit-tested in
  `test/unit/webview/popover-position.test.ts` and
  `test/browser/footnotes.spec.ts`. Fixed positioning avoids `.cm-scroller`
  overflow clipping the tooltip.
- `footnotes.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Injects `editor`, `commands`, `livePreview`, `render` and `rpc`; provides no
service. Listens to `render/preProcess` and `render/postProcess`, emits
`render/changed`, and uses `links.open` RPC for embedded-note navigation.
The feature switch is `vscodian.markdown.plugins.footnotes.enabled`.

## Limits and differences from Obsidian

Editing and undo use the native TextDocument. Definition ranges include multiline
continuations. A definition inside a quote or callout counts as the note's own (an unquoted one
with the same label wins), though a
plain quote shows one whose body is a single word or link as raw source, and a
rendered callout hides it. Obsidian's Live Preview shows a reference as its own
`[^label]` source; this plugin shows numbers instead (owner decision). Like
Obsidian's Live Preview there is no rendered footnotes
section and no back-reference links. Obsidian's Reading view adds a
footnotes section at the end of the note; it is declined with Reading view
itself (owner decision, #699). An inline footnote already rendered in a table cell
keeps its number and jump target when text above the table changes, until the
cell renders again. Preview ancestry prevents recursive footnote enhancement. Rendered
embedded-note links re-enter the host's authorized navigation path.
