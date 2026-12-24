# Templates

**Insert Template** picks a note from your templates folder and inserts it at
the caret, filling in the date, the time and the note's title. **Insert
Current Date** and **Insert Current Time** write the date or the time at the
caret. Obsidian's Templates core plugin.

## How it works

The command reads the active VSCodian editor's vault and its
`templates.*` settings (seeded from the vault's `.obsidian/templates.json`
by `obsidianCompat`), lists the Markdown files under the folder from the
vault index, and asks for one. It expands the chosen text with the shared
`expandTemplateWithReport` (`src/markdown/templates.ts`), then, inside the
panel's document action, flushes the webview, captures its selection, maps it
to source offsets and replaces it through `hostDocuments.apply`. The caret is
then moved after the inserted text.

A template with properties is merged as in Obsidian
(`src/markdown/template-insert.ts`): its properties join the note's, keeping
the note's values, adding missing keys and joining lists without
duplicates, through the YAML-safe property merge; only the body goes in at
the caret (below the properties when the caret is inside or above them).
A note without properties gets the template's block at its top. When the
note's properties are not valid YAML, only the body is inserted and a
message names the note. Variables in the template's properties are filled
in as written when the YAML stays valid; otherwise each value holding one
is written quoted (`src/markdown/template-header.ts`). A template whose
properties are still not valid YAML gets only its body inserted, never its
`---` block, and the message names the template. A body inserted right
after a closing `---` with no line break gets one first.

Insert Current Date and Insert Current Time need no templates folder: they
format the current date or time with `templates.dateFormat` or
`templates.timeFormat` (`currentDateTime`) and insert it at the selection's
head, leaving any selected text in place, with the caret after it, as
Obsidian's commands do (`insertAtCaret`). Neither has a key, as in Obsidian.

Tokens: `{{title}}` (the destination note's basename), `{{date}}`,
`{{time}}`, and `{{date:FORMAT}}` / `{{time:FORMAT}}`, their names in any
case (`{{Title}}`, `{{DATE:YYYY}}`), as Obsidian matches them. Formats are Moment.js
patterns in local time, written by `src/markdown/moment-format.ts` (shared
with Bases): years (`YYYY`, `YY`, `Y`, and `YYY`, which Moment reads as
`YY` then `Y`), quarters, months (`M`, `MM`, `MMM`, `MMMM`, `Mo`), days
(`D`, `DD`, `Do`, `DDD`, `DDDD`), weekdays (`d`, `dd`, `ddd`, `dddd`, `E`),
ISO weeks (`W`, `WW`, `GGGG`, `GGGGG`), weeks that start on Sunday with week 1
holding January 1 (`w`, `ww`, `wo`, `gg`, `gggg`, `e`), eras and their years
(`N`, `y`), hours (`H`, `HH`, `h`, `hh`, `k`),
`mm`, `ss`, fractions, `A`/`a`, offsets (`Z`, `ZZ`), `X`/`x`, the English
long formats (`L`, `LL`, `LT`, …), `[literal text]` and `\` before a token
to write it literally.

## Files

- `manifest.ts`: the three commands and the three settings.
- `host.ts`: the Insert Template, Insert Current Date and Insert Current
  Time commands.
- `list.ts`: the folder setting, the template files and the picker rows.
- `insert.ts`: applies the template's edits at the panel's selection, and
  inserts text at its head.

## Services, events and settings

- Injects the host services `hostCommands`, `hostDocuments`, `dialogs` and
  `settings`, plus `vaults` and `editors`. Provides nothing; no events.
- `vscodian.markdown.templates.folder` (empty: unset),
  `vscodian.markdown.templates.dateFormat` (`YYYY-MM-DD`),
  `vscodian.markdown.templates.timeFormat` (`HH:mm`),
  `vscodian.markdown.plugins.templates.enabled` (true).

## Limits and differences from Obsidian

- The template every new note starts with is not this plugin's: it is the
  `files.newNoteTemplate` setting (links README), which works with Templates
  off and fills in only the date and time, in the display language, its weeks
  included (`src/markdown/moment-locale.ts`).
- Templates write names and weeks in English whatever Obsidian's language (a
  base's `format()` writes them in the display language, as a new note's
  template does). Time zone names (`z`) and years of five or six digits
  (`YYYYY`, `YYYYYY`) are not written: Insert Template, Insert Current Date and
  Insert Current Time insert them as written and a message names them, and a
  Bases embed whose `format("…")` uses one says so above the view. A new note's
  template writes them as they are, with no message. `templates.json` formats
  carry over whatever their tokens.
- Works in VSCodian's editor only, not in VS Code's plain text editor.
- Inserting into a note with unsaved changes ends its current undo group,
  like other edits made by commands.
- `Weekly.md` and `Weekly.markdown` in one folder both show as `Weekly` in
  the template picker.
