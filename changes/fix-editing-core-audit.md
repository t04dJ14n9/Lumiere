- Markdown: **Add property** and **Add alias** on a note whose properties are
  not valid YAML now show an error message ("Fix the properties source before
  adding a field." or "... an alias.", in Chinese 请先修正属性源码，再添加字段 /
  别名), also in Source mode and with the Properties sheet hidden. Before, they
  did nothing and only wrote a line to the log.
- Markdown: typing is lighter in long notes. An edit below the Properties no
  longer parses their YAML again for the note's `cssclasses` (about 1.3 ms for a
  35-line header, each keystroke). Renumbering a long ordered list after a
  paste reads the list once, not once per pasted line (a 5,000-item list with 201
  pasted lines: 391 ms before, 20 ms now). Clicking a task checkbox no longer
  copies the whole note. The find bar recounts matches once typing pauses,
  not every 150 ms of a long burst. Moving the selection or scrolling no longer
  rewrites the sync status each time.
- Markdown: the list, blockquote, code block, checklist and Insert Callout
  commands, and Follow Link, no longer parse the whole note again on every run:
  they use the parse the editor already holds, or parse once and share it
  (a 20,000-line note takes about 230 ms to parse).
- Markdown: a rendered block whose processing fails (a diagram or embed that
  throws) now releases what it had started, and one failing cleanup no longer
  stops the others from running.
