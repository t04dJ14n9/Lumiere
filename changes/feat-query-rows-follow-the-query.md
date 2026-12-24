- Markdown: The rows under a `query` block now come from what the query asked
  for, as in Obsidian: every match is marked, `line:`, `block:`, `section:` and
  `task:` show only the lines that satisfied them, `task-todo:""` lists each
  open task, and tags and properties get rows of their own.
- Markdown: A query result is headed by the note's name with its match count
  and an arrow that folds its rows; the list is up to 800 px tall, and the
  limit of 25 rows per note is gone.
- Markdown: A click on a result opens the note at the match or property;
  Ctrl/Cmd-click or a middle click opens it in a new tab.
- Markdown: Property terms now find part of a value or name (`[aliases:plan]`),
  and take `EMPTY`, `TRUE`, `FALSE` and `<`/`>` on text and dates; `null`
  also finds the word.
- Markdown: Searches also find `ø`, `ł`, `ß`, `æ`, `ı`, `ð`, `ħ` and `þ` by
  their plain spellings, read `^` and `$` in a regular expression as a line's
  ends, find `.base` files by name, and list every file for a query of
  exclusions only, `""`, `line:""` or `content:""`.
- Markdown: A search of a canvas looks at its text cards, one at a time, and its
  name; no longer at file paths, link addresses or group and edge labels.
- Markdown: A regular expression that only matches nothing, such as `/^$/`,
  matches no note.
- Markdown: `task:` searches also look in a task's later paragraphs and code
  blocks, and a `section:` inside a `section:` looks under the outer heading.
- Markdown: The frontmatter `tags` key is read in any case (`Tags:`). Cached
  notes are indexed again once.
- Markdown: Query results are ordered by name without the extension (`Plan`
  before `Plan 2`).
