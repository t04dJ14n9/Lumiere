- PDF: **Copy Link for Notes** names the selected passage in its link,
  `[p. 3](/papers/a.pdf#page=3:~:text=…)`, so the PDF paints that passage as a
  backlink overlay where the note links to it, not just the page. A passage of
  up to about ten words is named whole; a longer one by its first and last five
  words (eight characters of Chinese or Japanese), each grown until the page
  resolves them to the selected text and not an earlier repeat of the same
  words. A selection across pages has one link per page, each with its own
  page's words. Only what must be is percent-encoded, so Chinese stays readable
  in the note. The directive now follows the page after one `#`, as the
  standard has it (`#page=3:~:text=…`); links written `#page=3#:~:text=…`
  before keep opening and painting, and the agent tools write the new form too.

- Markdown: a link to a PDF written `paper.pdf#page=3:~:text=…` (what Copy Link
  for Notes now writes) opens the PDF at that page, as `#page=3#:~:text=…`
  does.
