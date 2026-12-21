- PDF: **Breaking change.** Reader bookmarks have been removed. Use highlights,
  **Copy Link for Notes**, and the remembered reading position instead.
- PDF: **Breaking change.** Annotation files now contain plain EmbedPDF bundles
  (`embedpdf/annotations`), named by the PDF's SHA-256. Lumiere no longer reads
  annotation files written by Lumiere 0.1.61 or earlier and leaves them untouched;
  new annotations on such a PDF are not saved until its old file is removed.
