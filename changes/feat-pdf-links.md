- PDF: every link in your notes that names a place in a PDF highlights it
  there, as Obsidian's PDF++ plugin does: wikilinks, embeds and properties as
  well as Markdown links, and the links that Obsidian and PDF++ write
  (`selection=`, `rect=`, `annotation=`, `color=`). A click on the link scrolls
  to the place and flashes it.
- PDF: a highlight takes the color its link names. `vscodian.pdf.linkColors`
  holds the names; it starts with PDF++'s Yellow, Red, Note and Important. Links
  without a color highlight in yellow instead of blue.
- PDF: **Copy Link for Notes** writes links that Obsidian follows too, and that
  PDF++ highlights. Obsidian took the earlier ones for web links; VSCodian still
  reads them. Links with a second `#` (`#page=3#:~:text=…`) are read again.
- PDF: rest the pointer on a highlight and a card shows what your notes say
  about it. Click an entry to open the note there; a highlight with several
  links shows the card on a click.
- PDF: **Add Quote to Note** (Ctrl+Alt+Enter, macOS Ctrl+Cmd+Enter) puts the
  selected text and its link straight into the note you used last, at the
  cursor.
- PDF: **Copy Link for Notes in Color** copies a link that highlights in the
  color you pick, and `vscodian.pdf.noteLinkFormat` chooses a quote, a PDF++
  callout or the link alone.
- PDF: rest the pointer on a link inside a PDF (a citation, "Figure 3",
  "Section 2") to see where it goes: the reference, or the figure with its
  caption, with the page number. A click still follows the link.
- PDF: a link in a note goes to the PDF where it is already open, instead of
  opening a second copy over the note, and you keep typing in the note. A PDF
  that is not open yet goes to the side that already shows a PDF.
- PDF: Backlinks for a PDF can show **Only This Page**, lists each note's
  links by page, and selecting one shows the place in the PDF and opens the
  note beside it, while you stay in the PDF.
- PDF: with regions on, a copied region is a picture of that part of the page.
- PDF: a copied quote no longer breaks Chinese or Japanese sentences with
  spaces at line ends, and a highlight's quote no longer splits a word
  hyphenated at a line end.
- Markdown: an embed of a PDF link with `rect=` or `viewrect=` shows that part
  of the page as a picture, as PDF++ does. Double-click it to open the PDF
  there.
- Markdown: `![alt](paper.pdf)` shows the PDF instead of a broken image, and
  **Open PDF** on an embed goes to the passage or box its link names, not only
  to the page.
- Markdown: `> [!PDF|red]` callouts show a highlighter and the highlight's
  color, from `vscodian.pdf.linkColors`.
- Markdown: a chat link to a line of a note (`note.md#L316` in Claude) opens
  VSCodian at that line. It opened the note at its top, stopped a few lines
  short, or left the note in the text editor.
