- Changed: A wikilink to a heading or block without its own text reads as
  Obsidian shows it (`Note > Heading`, `Note > ^id`, `A > B` for `[[#A#B]]`),
  in Live Preview, rendered blocks and the links' `displayText`. The vault
  snapshot version is 7, so cached vaults are parsed again.
- Fixed: A note whose webview gains the focus with nothing in it focused (the
  tab shown after Ctrl+W closes the one in front) focuses the editor.
