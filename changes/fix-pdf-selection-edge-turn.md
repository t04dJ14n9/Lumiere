- PDF: a text selection runs on past the screen. Holding a selection drag
  at the viewer's top or bottom edge (left or right when pages run
  sideways) scrolls the view, faster the closer to the edge, and the
  selection follows. In page-by-page scrolling the page scrolls to its end
  and then turns after a short hold, so a selection can continue onto the
  next or previous page. A drag that starts on text at the edge selects as
  before: it scrolls only once the pointer has been away from the edge, or
  past it. Before, a drag that began on text never moved the view. Each
  pointer movement with the button held allows at most one screen of
  scrolling or one page turn, so a button released outside the window
  (which VS Code does not report) cannot scroll the document on without end;
  a still hold at the edge therefore stops after one screen.
