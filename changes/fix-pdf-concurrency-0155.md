- PDF: Bookmarks saved from two windows at once are all kept. A save that
  finds the bookmark file changed by another window merges into it instead of
  overwriting it, and a copy of bookmarks carried to a rewritten PDF never
  replaces a file that another window has created there meanwhile.
- PDF: A bookmark whose id the file holds twice cannot be renamed or removed
  until the file is fixed by hand, since removing the first copy would bring the
  hidden second one up in its place.
- PDF: Export Annotated Copy never replaces an existing file, a symbolic link
  to one included, and never writes into a protected folder. Choose a new name
  for the copy.
- PDF: Backlinks from a note are not undone by a read of that note that began
  before the note was saved, changed or deleted.
