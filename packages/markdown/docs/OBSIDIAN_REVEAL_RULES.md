# Obsidian Live Preview: when is raw Markdown revealed?

Measured on 2026-10-10 in **real Obsidian 1.14.4** (Live Preview, default settings, `/tmp/obsidian-test-vault`), driven over the Chrome DevTools protocol (`--remote-debugging-port`).
For every case the caret was moved to every character offset (`editor.setCursor`) and the *visible* text of the editor DOM was read. Text inside `.cm-transparent`, or in a `display:none` element, counts as hidden. The probes and raw results are in `/workspace/obsidian-probe/` (`inline.mjs`, `block.mjs`, `dump.mjs`, `sel.mjs`).

## Answer

**Obsidian does not reveal the whole line. It reveals only the element the caret touches, with a few line-level and block-level exceptions, and only while the note has the keyboard focus.**

## Focus (read in Obsidian 1.16.2)

Rules 1–12 say what a caret or selection touches. Without the focus it reveals
nothing: the note is drawn as if there were no caret. VSCodian does the same.

- **Focused** means the window is active and the note's own text has the
  keyboard. A table cell, a property field, the find bar, a dialog, a sidebar
  and Vim's `:` line all leave the note unfocused. An image's buttons and
  inspector and VSCodian's own menus take the focus without ending the reveal.
  VS Code's right-click menu takes it like anything else (the page cannot tell
  when that menu closes elsewhere), so the source hides while it is open. A
  press on a gutter (a fold arrow, the change bar) leaves the focus in the note.
- **Just opened**, nothing is revealed until the caret or selection is first
  set (a click, a key that moves it, a command) or the text is edited. A jump
  that places the caret (a link to a heading, a search hit, the outline, Go
  Back) does reveal, and so does a caret taken over from a text editor (Go to
  Line, Go to Symbol); a position restored from last time or carried back from
  Cursor's Edit mirror, or a change made elsewhere, does not. Obsidian still shows a callout or formula that starts a
  note; VSCodian keeps blocks to the same rule as inline elements.
- **Clicking into an unfocused note** never shows where the caret was before:
  the source at the new caret appears on release. A press that brings the focus
  but sets no caret (a drag over a callout's text) reveals nothing. One that
  does neither (a Copy button, a drag over a diagram's label) leaves the note as
  it was.
- While the button is down nothing is revealed or hidden, a change of focus
  included.
- A change of focus is drawn at the next frame; a hop away and back before it
  draws nothing. The line at the top of the view stays where it is.
- The matches the find bar highlights (the current one, or all after Find all)
  reveal what they touch with or without the focus, and show a table holding
  one as source. Images stay drawn.
- A click at the edge of hidden marks puts the caret outside them (`|**bold**`,
  `**bold**|`, `a|\*b`; a heading's `##` excepted).
- A drag or a Shift-click that selects the whole visible text of a span takes
  its marks; part of it, and it stays inside them; none of it, and an end among
  the marks leaves the span. Over several lines, an end at hidden marks moves
  outside them.
- **Up, Down and End from a caret inside a block still drawn** (restored, not placed yet)
  move from the caret's own line: the source shows first.

1. **Inline elements** (bold, italic, strike, highlight, inline code, links, wikilinks, embeds, math, inline HTML, autolinks): the raw syntax of an element shows when the caret or selection is inside it **or touching its first or last character** (inclusive on both ends). Other elements on the same line stay rendered. **Images** (embedded or Markdown, inline or alone on a line) are the exception since Obsidian 1.13: they stay rendered whatever the caret or selection does, and show their source only after Enter or Tab on a selected image, until the caret leaves it (measured on 1.14.4). Obsidian 1.12 and earlier revealed an image like any other element, the image kept after its source. **VSCodian follows 1.12 here** (owner request 2026-11-21, a deliberate difference from 1.13+; see "Intentional divergence: images" below).
2. **Elements that directly abut each other** (zero characters between them, e.g. `**a**~~b~~` or `[x](y)[[z]]**c**`) are revealed **together as a chain**. One character or a space between them breaks the chain.
3. **Nested elements** (e.g. `**b _i_ b**`, `[t **b** t](u)`, `==h `c` h==`): touching the **outermost** element reveals the outer *and every inner* element, even if the caret is not inside the inner one.
4. **Selections** (non-empty): every element the selected range overlaps or touches is revealed. With multiple cursors, each cursor reveals the elements it touches.
5. **Line-level exceptions** (revealed when the caret is anywhere on the line, regardless of position):
   - backslash escapes (`\*`, `\[`): all escapes on the line are shown;
   - heading `#` marks;
   - the `>` of a quote line (only the line the caret is on; the other lines of the quote keep their bars);
   - horizontal rules (`---`, `***`): source replaces the rule.
6. **Block-level exceptions** (revealed when the caret is anywhere in the block):
   - fenced code: the opening fence line (with language) and the closing fence are both shown; the body is always raw; a block with no closing fence hides nothing (read in Obsidian 1.16.2);
   - callouts: a rendered widget until the caret enters it; then every line becomes source (`> [!note] title`), with `>` shown only on the caret's line and inline elements still per-element;
   - display math `$$ … $$`: widget until the caret is inside, then the whole source, with the rendered formula kept below it (measured 2026-10-17: same height as before, under the closing `$$`). The preview is a block under the closing `$$` when the `$$` stand on their own lines, and inline after the closing `$$` when text shares their line; it is typeset again as the TeX changes (read in Obsidian 1.16.2). VSCodian does the same, inline `$$…$$` in a paragraph included; an unclosed `$$` and inline `$…$` get no preview. One difference: `$$` after quote markers count as standing on their own line, so quoted display math, which VSCodian renders as a block, keeps a block preview (Obsidian renders it, and so previews it, inline in the quote);
   - HTML blocks: widget until the caret is inside, then the whole source; `embed`, `link`, `meta`, `object`, `script`, `style` and `webview` elements always stay source (read in Obsidian 1.16.2).
7. **Task items**: `- [ ]` is revealed only when the caret touches that range (columns 0 to 5 inclusive, so not after the space); the item text never changes.
8. **Footnote definitions** `[^1]: text`: the `[^1]:` marker is revealed when the caret touches it, `[` to `:` (read in Obsidian 1.16.2; a rendered number otherwise); inline elements in it follow rule 1.
9. **Never hidden** (raw always visible): list bullets and numbers (drawn by CSS), tags `#tag`, comments `%%…%%` (the `%%` stay visible), footnote references `[^1]` and `^[inline]` (Obsidian 1.14.4 shows them raw; 1.16.2, read in code, draws `[^1]` as a small label with its name and hides the brackets until the caret reaches it; VSCodian draws a number, see the intentional divergence below).
10. **Never raw in Live Preview**: tables (a widget; the caret reveals the raw text of the *cell* it is in only; a find match shows the table's source, read in Obsidian 1.16.2) and frontmatter (Properties widget; raw only in Source mode or `propertiesInDocument: source`).

11. **Clicking a rendered block** (measured 2026-10-17 in a throwaway vault, by mouse clicks over the DevTools protocol): display math and callouts reveal on a click, which selects the formula (without the `$$` lines) or the whole callout, with the selection's head at its start. Inline math selects the formula without its `$`. Mermaid and other rendered code blocks stay rendered on a click or double-click; their "Edit this block" button reveals them with the code between the fences selected. The button does the same for math (the formula) and callouts (the whole block).

12. **Clicking links, tags, embeds, images and rules** (measured 2026-10-17 in a throwaway vault, 74 click cases, by clicking the same rendered element in Obsidian and in VSCodian's editor and comparing the selection, the note and what was opened):
    - Obsidian (measured 2026-10-17): a plain click on a rendered link, wikilink, bare URL or autolink opens it and leaves the caret where it was; Cmd-click opens a note in a new tab, Cmd+Alt-click in a split; Alt-click places the caret in the link's source and Shift-click extends the selection there, without opening;
    - **VSCodian (BH-020 / user 2026-10-22):** plain click reveals the link source and places the caret (does not navigate); Ctrl/Cmd-click opens a new tab (since 2026-11-21, owner decision, as Obsidian 1.15.0's code does; it followed in the same editor before) and so does a middle click; Ctrl/Cmd+Alt-click opens beside; Shift-click extends without following;
    - an unresolved wikilink opens (Obsidian creates the note);
    - a click on a tag places the caret where it was clicked and searches for `tag:#name`;
    - a click on an embedded note's content selects the whole embed source, the head at its start; a link inside the embedded note opens instead;
    - a click on an image, embedded or inline, selects it (Obsidian 1.13 and
      later; 1.12 did nothing), and so does ArrowRight with the caret just
      before it or ArrowLeft just after it (the next press moves past it):
      it stays rendered, outlined, with no Edit button; then `+` and `-`
      resize it in steps of 25 px
      (up to the text's width), `0` removes the size, Enter selects the file
      name, Tab goes where the size is written, Backspace or Delete removes
      the embed, and Escape or moving the caret lets it go. VSCodian keeps the
      click and its keys but shows the image's source while it is selected,
      and its arrow keys move through that source (see "Intentional
      divergence: images");
    - a click on a drawn horizontal rule selects its source, the head at its start;
    - checkboxes toggle on a click, in lists, nested lists and callouts.

    Obsidian's Live Preview does not render a list inside a plain quote (`> - [ ] task` stays text), so there is no checkbox there to click. VSCodian renders and toggles it, as Obsidian's reading view does: a deliberate difference.

Decision for our editor: follow all of this, **except** footnote references (ours render as numbered superscripts, with the raw text revealed when the caret is inside), **rendered link clicks** (plain reveals / Mod opens a new tab — BH-020; the user's preference, diverging from the 2026-10-17 Obsidian measurement above) and **images** (their source shows at the caret, as in Obsidian 1.12; owner request 2026-11-21).

## Detail

Offsets are relative to the element's start; "touch" means `caret >= from && caret <= to`.

| Element | Example | Revealed when | Verified by |
|---|---|---|---|
| bold, italic, strike, highlight, inline code (several per line) | `aa **b** bb *i* cc ~~s~~ dd ==h== ee `c`` | caret in `[from,to]` of that element only | `inline.mjs` case "emphasis x5" |
| abutting elements | `**a**~~b~~==c==`d`_e_` | caret anywhere in the chain `[3,38]` reveals all five | "adjacent", "adj2", "adj-link" |
| elements separated by 1 char or a space | `**a**x~~b~~y==c==` | each independently | "gap1", "gap-space" |
| nested | `**b _i_ b**`, `==h `c` h==`, `***bi***` | caret touching the outer reveals outer + inner | "nested", "link-with-format" |
| link `[t](u)`, `[t][ref]`, `[t](<a b.md>)` | | element only | "links", "link variants" |
| wikilink `[[A]]`, `[[A|alias]]`, `[[A#H]]`, `[[A^b]]` | | element only | same |
| autolink `<https://…>` | | element only | "links" |
| bare URL | `https://z.io` | nothing to hide | "links" |
| embeds `![[x]]`, `![alt](x)`, `![[x|100]]` | | element only (images: 1.13+ never; VSCodian: element only; the embed, image or not, stays drawn after its source) | "embeds" |
| math `$x$`, `$$x$$` inline | | element only | "math" |
| inline HTML `<b>x</b>`, `<span>`, `<br>`, `<a href>` | | element only, from the opening tag to the closing one; an element alone on its line also from anywhere on that line | "misc"; read in Obsidian 1.16.2 |
| escapes `\*` `\[` | | **whole line** | "escapes" |
| tag, comment `%%c%%`, footnote ref `[^1]`, `^[inline]` | | never hidden | "misc", "footnote-inline" |
| selection | `aa **b1** bb **b2** cc **b3**`, select 5–17 | b1 (touched at 5) and b2 revealed, b3 hidden; select 10–11 (between) reveals none | `sel.mjs` |
| multi-cursor | cursors in b1 and b3 | b1 and b3 revealed, b2 hidden | `sel.mjs` |
| heading `# x` | `## H **b**` | `##` anywhere on the line; `**b**` only when touching | `block.mjs` b1 |
| list bullet / number | `- a`, `1. a` | never hidden | b1 |
| task `- [ ]` | | caret 0..5 | b2 (per column) |
| quote `> x` | 2 lines | `>` on the caret line only; no row of the text moves sideways (on a list item's line the bullet makes room for the `>`) | b1 |
| callout | `> [!note] T`, `> body` | whole callout becomes source lines when the caret is in it; `>` only on the caret line | b3, c2, c3 |
| code fence | ```` ```js … ``` ```` | both fences when the caret is anywhere in the block | f.md |
| hr `---`, `***` | | that line | f.md |
| table | | never (cell-level raw only) | t.md |
| frontmatter | | never (Properties widget) | fm.md |
| footnote definition | `[^1]: text` | caret from `[` to `:` | read in 1.16.2 |
| `$$` block | | whole block when the caret is inside | mix.md |
| HTML block `<div>` | | whole block when the caret is inside | mix.md |
| `%% … %%` comment block | | `%%` always visible; inner formatting per element (VSCodian: the block, blank lines included, is one dimmed comment and its inner Markdown is not formatted, so a heading inside is not a heading) | mix.md |

How VSCodian bounds a `%%` comment block, in the editor and the reading view
alike (`dialect/comments.ts`, `html/comments.ts`): a line starting with `%%`
(indented less than code, counted from its quote or list item) that does not
close on it opens the block, and ends a paragraph above it unless that
paragraph has a `%%` of its own still open (then the line closes it). The
block ends at the next `%%`; text after it on that line is parsed as a new
block, so its links, tags and `^id`s count. **Unmeasured:** a `%%` that
nothing closes runs to the end of the note, or of the quote or list item it
is in. mix.md and b3.md close every comment, so how Obsidian ends an
unclosed one has not been measured. Also unmeasured, and different in
VSCodian: a `%%` opened mid-line in a paragraph stays open only within that
paragraph, while Obsidian is believed to carry it over blank lines to the
next `%%`.

## Differences found in our editor (before this change)

Our rule was "an element is revealed when a selection range touches its own node", which matches rule 1 and 4, but:

- nested elements: the inner element stayed hidden when the caret was only in the outer one (rule 3);
- abutting elements were not chained (rule 2);
- escapes were revealed per escape, not per line (rule 5);
- quote marks were revealed for the whole quote, not per line (rule 5);
- see the results section below for the rest.

## Measured facts and our contract

Everything above the table's "boundary" rows is a **measured fact** about
Obsidian 1.14.4 (raw results and scripts: `obsidian-measurements/`). What our
tests pin is the **compatibility contract** derived from those facts, and each
exact-boundary rule (a caret touching an element's first or last character,
task columns 0-5, the quote marker) has a measured case behind it in
`inline-cases*.json` / `r*.json`. If Obsidian changes, re-measure with the
scripts, update the facts, and then change the contract and its tests.

## Intentional divergence: footnote references

Obsidian's Live Preview left a footnote reference raw up to 1.15 and labels it
with its name since 1.16 (rule 9). Ours renders
each reference as a superscript number, numbered in order of first reference,
and reveals the raw `[^id]` text when the caret is inside
(`src/plugins/footnotes/README.md`). This is a deliberate product decision, not a measurement gap, and the
reveal tests for footnotes pin our rule, not Obsidian's.

## Intentional divergence: images (owner request 2026-11-21, Obsidian ≤1.12 behaviour)

Obsidian 1.13 and later keep an image rendered under the caret (rule 1)
and show its source only after Enter or Tab on a selected image. At the
owner's request (2026-11-21) VSCodian shows an image's source as Obsidian
1.12 and earlier did, keeping the image after it, the way display math
keeps its formula (rule 6). The rules, which the tests pin:

1. **Reveal.** An image embed (`![[a.png]]`, `![[a.png|100]]`, `![alt](a.png)`,
   a `data:image/…` URL) shows its source when a selection touches it by
   rule 1: the caret on its first or last character or inside it, any
   selection overlapping or touching it, each of several carets. Images
   join chains of abutting elements again (rule 2: `**b**![[a.png]]`
   reveals both) and reveal inside a revealed outer element (rule 3).
2. **Focus.** Only while the note has the focus, as everything else; without
   it, and under a match of the find bar, the image is drawn only. An image's own
   controls (its inspector, its size and zoom buttons, ⤢) take the focus
   without ending the reveal: drawn again, the image would close the inspector
   it had just opened.
3. **Placement.** While its source shows, the image stays drawn just
   after it, where VSCodian draws it when the source is hidden. As a block
   below the source line when the embed is alone on its line, also after a
   list or quote marker (`- ![[a.png]]`, `1. ![[a.png]]`, `> ![[a.png]]`);
   a caret on that line's trailing spaces reveals it too. Inline right
   after the source otherwise: in a sentence, in a task item
   (`- [ ] ![[a.png]]`, whose image stays in its line), in a revealed
   callout. Where Obsidian 1.12 put the image of a list item that holds
   only an image was not measured; VSCodian keeps it where it was, so
   revealing never moves it from block to line.
4. **Click.** A click on the image selects it as rule 12 describes
   (outline, `+`/`=`/`-` resize, `0`, Space opens the inspector, Enter
   selects the file name, Tab the size, Backspace or Delete removes it,
   Escape lets go or, after Enter or Tab, selects it again), the caret at
   its start, so its source shows too. While the button is down nothing
   moves (every reveal waits for the release); on release the source
   appears and a block image is scrolled back to where it was under the
   pointer (an image in a line of text moves along its line by the
   source's width). A double-click opens the inspector even so: a second
   press of a double-click (the browser's count, within 800 ms and 12 px
   of the first) that misses the image the first press selected, because
   it moved, opens that image's inspector instead of selecting a word of
   its source. The caret stays hidden while the image is selected: its
   keys resize or edit the image rather than type.
5. **Arrow keys.** No arrow key selects an image: with its source shown,
   the arrows move through the source as through a link's, and a selected
   image's arrow moves the caret one character and lets the image go.
   Up and Down (and Vim's `j`/`k`) enter an image alone on its line as
   any revealable block, at the image's source even after a list, quote or
   indentation prefix (its source line first, then past the image).
6. **Images in rendered blocks** (a callout, a table, an HTML block) belong
   to that block: a click on one is the block's, not an image selection.
7. **Other embeds** (a note, PDF, audio, video, base or other file) place
   their drawing the same way (rule 3), as in Obsidian (read in Obsidian
   1.16.2): the source shows on touch and the embed stays drawn after it,
   as a block below a line that holds only the embed, inline otherwise. It
   is moved, not drawn again, so it does not reload and a PDF keeps its page
   and scroll position. A click on an embedded note's content selects its
   source there too. A fenced `html-embed` block shows its code alone.
