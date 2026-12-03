- PDF: a text selection runs on past the screen. Holding a selection drag
  at the viewer's top or bottom edge (left or right when pages run
  sideways) scrolls the view, faster the closer to the edge, at the same
  speed on any display, and the selection follows. In page-by-page
  scrolling the page scrolls to its end and then turns after a short hold,
  so a selection can continue onto the next or previous page; going back
  lands at the end of the previous page. A drag that starts on text at the
  edge selects as before: it scrolls only once the pointer has been away
  from the edge, or past it. Before, a drag that began on text never moved
  the view. Each pointer movement with the button held allows at most one
  screen of scrolling or one page turn, so a button released outside the
  window (which VS Code does not report) cannot scroll the document on
  without end. A pointer held perfectly still at the edge therefore
  scrolls one screen and stops; any movement, even a pixel, starts it
  again.
