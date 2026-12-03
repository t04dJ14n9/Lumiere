- PDF: **Keep mine** on a Save-into-PDF conflict still writes the annotated
  file after the automatic disk-change reload would have started. The
  Reload / Keep mine dialog holds that reload until you choose, and a
  confirmed overwrite is no longer dropped in silence if a reload has
  already begun. If Keep mine cannot write, **Retry** writes the annotations
  you kept, even if the file has been reloaded meanwhile, and Save into This
  PDF on a PDF that is not open says so instead of holding reloads. After a
  save, the viewer no longer ends up showing another program's version of
  the file that your save had just replaced, and a failed save into the PDF
  is reported even when the file changed while the confirm was open.
