- PDF: **Keep mine** on a Save-into-PDF conflict still writes the annotated
  file after the automatic disk-change reload would have started. The
  Reload / Keep mine dialog holds that reload until you choose, and a
  confirmed overwrite is no longer dropped in silence if a reload has
  already begun. If Keep mine cannot write, **Retry** keeps the annotated
  bytes and asks again if the file has changed since that attempt. Save into This
  PDF on a PDF that is not open says so instead of holding reloads. After a
  save, the viewer no longer ends up showing another program's version of
  the file that your save had just replaced, and a failed save into the PDF
  is reported even when the file changed while the confirm was open.
  Save confirmation applies only to the PDF you saw when it opened.
  Oversized annotated exports now report the size limit and leave reloads working.
