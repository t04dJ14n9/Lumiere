- PDF: Links that older versions wrote as `#page=3#:~:text=…` are no longer
  read: a click in a note opens the PDF where you left it, no highlight is
  painted, and **Open Location…** reports the link as invalid. Delete the
  second `#` to use such a link again.
- PDF: `vscodian.pdf.copyLinkForAgent.target` no longer offers `cursor` and
  `chat`, which only copied, as `clipboard` does.
- PDF: A `<sha256>.json.lock` file that an older version left in the
  annotations folder is no longer cleared away. Delete it if saving
  annotations fails.
