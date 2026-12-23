- Markdown: Bases shows and compares dates and times in your local time,
  and `today()` is your local date.
- Markdown: Bases `file.hasLink` now finds property links, heading links,
  embeds and encoded Markdown links, and no longer matches another note
  with the same name. `file.links` includes links in properties.
- Markdown: `link.asFile()` in a Bases formula reads the linked note,
  including `asFile().properties`.
- Markdown: Bases `replace()` and `split()` accept regular expressions,
  `split()` honours its count, and durations stay durations when added,
  multiplied or divided.
