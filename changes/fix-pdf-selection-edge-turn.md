- PDF: a text selection runs on past the screen. Holding a selection drag
  at the viewer's top or bottom edge (left or right when pages run
  sideways) scrolls the view, faster the closer to the edge, at the same
  speed on any display, and the selection follows, over as many pages as
  you hold it. In page-by-page scrolling the page scrolls to its end and
  then turns after a short hold, and keeps turning while held; going back
  lands at the end of the previous page. Held past a page's text, in a
  margin or below a page shorter than the window, the selection runs to
  the end of that page's text (the start, at the top edge). A drag that
  starts on text at the edge selects as before: it scrolls only once the
  pointer has been away from the edge, or past it. Before, a drag that
  began on text never moved the view. The scroll stops when the button is
  released, the tool changes, or the window loses focus. VS Code reports
  nothing once the pointer is outside the window, so a button released
  there is not seen: the scroll goes on until the pointer comes back, or
  the document ends.
