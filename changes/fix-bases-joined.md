- Markdown: a base lists every file of the vault, as Obsidian does: images,
  PDFs and other attachments as well as notes, each under its name with its
  extension. A base without filters now shows all of them.
- Markdown: a long base view draws 500 rows at a time, with **Show more**.
- Markdown: bases now show the values Obsidian shows. Every documented
  function, operator and summary works: `date + "1M"` adds a calendar month,
  `file.properties`, `keys()`, `map()`, `filter()`, `reduce()`, `html()`,
  `image()`, `icon()`, `random()` and `relative()` give results, and nested
  properties are objects, no longer JSON text.
- Markdown: results follow Obsidian where they may surprise: a column's Average
  divides by all rows, `!done` on a note without `done` is empty, `file.links`
  includes embeds, and a property that is one Markdown link counts for
  `file.hasLink` and backlinks.
- Markdown: a formula or filter that cannot be worked out says why, instead of
  leaving a cell empty; a runaway formula stops.
- Markdown: `file.ctime` in a base is when the file was created, not when it
  was last modified.
- Markdown: `file.tags`, `file.links`, `file.embeds` and `file.backlinks` in a
  base hold what Obsidian's do, so a note that links to itself is among its own
  backlinks and links keep their `#heading` and alias.
- Markdown: a base reads tags as Obsidian does: not from a `tag` property, and
  a text such as `tags: a, b` is no tag (write a list).
- Markdown: a canvas has `file.links` in a base and is among the backlinks of
  what it links or holds.
- Markdown: in a base, links to the same file and heading are equal however
  they are written, and `file.links.contains(this.file)` finds a note that
  links with a heading or a folder path. Text functions on a link read its
  target, not its alias.
- Markdown: in a base, an excluded file is still found by links and `file()`,
  and a base in an excluded note has that note as `this`.
- Markdown: in a sorted base, rows with no value come last in both directions
  (beside a checkbox they count as unchecked), rows that tie are in the natural
  order of their paths (`item2` before `item10`, case ignored), a `file` column
  sorts by path, not by name, and a sort on a property the base does not have
  is ignored.
- Markdown: a base groups rows whose values are `==` (`1` and `"1"`, `Tom` and
  `[Tom]`) and heads the group without a value `None`, last in both directions.
- Markdown: a base's column headers are Obsidian's (**file name**, **created
  time**), a view without columns shows the file name alone, and an empty `or`
  filter matches no file.
- Markdown: cards in a base show the cover named by their `image` property: a
  link, a path or an `image()` as the row's note writes it, a web address in a
  trusted workspace, a `#rrggbb` colour, or the first of a list. A click
  anywhere on a card opens its file.
- Markdown: base cells show durations in words (`2 days`), unresolved links
  dimmed, and tags that search on a click.
- Markdown: in a base, only the **file** and **file name** columns are links;
  **file path**, **file base name** and **file full name** are plain text.
- Markdown: Mod-click on a file or link in a base opens it in a new tab, and a
  file whose name holds `#` opens.
- Markdown: an image, audio or video file whose name holds `#` is shown as one,
  not as an attachment card.
- Markdown: a base's `format()` writes month and weekday names, long formats
  such as `LL`, ordinals, AM and PM and week numbers in VS Code's display
  language; templates keep English.
- Markdown: hours, minutes and seconds added to a date move the clock's reading
  across a clock change, and adding the time between two dates gives a date
  with a time.
- Markdown: `containsAny` and `containsAll` on a text, `linksTo`, `hasLink` and
  `link()` refuse an argument of the wrong type; a syntax error's position
  counts characters.
- Markdown: a `.base` file Obsidian would refuse is refused too, with its
  message: views need a `type` and a `name`, and `filters` is a text or one
  `and`, `or` or `not` group.
- Markdown: spellings Obsidian does not know are gone from bases:
  `taggedWith()`, `inFolder()`, `upper()`, `matches()` on a text and number
  functions on a duration (write `file.hasTag()`, `file.inFolder()`,
  `/re/.matches(text)` and `.days.round()`), duration units such as `mo`, `min`
  or `1.5d` (write `1M`, `1m`, `36h`), `file.extension` and `file.outlinks`,
  the `Mean` summary, and in a `.base` file the `display`, `columns` and text
  `sort` forms and `status: done` filters.
