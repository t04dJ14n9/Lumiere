- PDF: Backlink overlays and `find_notes_citing_pdf` now come from the vault
  index alone, so notes are read once, not a second time for the PDF. A link
  in an open note counts before it is saved, and in a vault that is still
  being indexed they appear once it is ready.
- PDF: PDFs in hidden folders such as `.raw`, or in folders the index skips,
  show no backlinks, as in Obsidian, which does not index them. A PDF outside
  every workspace folder shows links only from vaults already open in the
  window.
