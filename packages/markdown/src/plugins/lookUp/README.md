# Look Up (plugin id `lookUp`; command Look Up)

On macOS, **Look Up** in a note's right-click menu opens the word you
right-clicked in the Dictionary app, as the same item does in VSCodian PDF.
In Obsidian, as in other Chromium-based apps, the equivalent is macOS's own
gesture (a force click or a three-finger tap on a word), which this plugin
does not replace.

## How it works

macOS's gesture never reaches the page: Chromium reads the word under the
pointer from the DOM itself, so all VSCodian can do for it is keep notes'
text real, uncovered and selectable (`test/browser/look-up.spec.ts` guards
that). The menu item is the path that does not depend on the system setting
or on VS Code. When the menu opens, the webview half records the word: the
selection if it is one word (a secondary click on macOS selects the word
under the pointer first), else the word drawn under the pointer, read from
the rendered text with Unicode word boundaries and its punctuation trimmed.
It reads it then rather than when the item runs, because selecting the word
moves the caret and Live Preview reveals that line's Markdown, shifting the
text under the pointer. Choosing the item sends the word to the host half,
together with whether the webview runs on macOS
(`navigator.userAgentData.platform`, else `navigator.platform`). The host
half checks the word again, builds the `dict://` URL and opens it with
`navigation.external`, when the note is drawn on macOS or the host itself is
macOS.

The webview's platform decides, not the extension host's, because VS Code
opens the URL on the machine that draws the note. In a remote window (SSH,
a container) the extension host is Linux, while the note, the Dictionary
app and the place `vscode.env.openExternal` opens URLs are all on the
reader's Mac. The webview is untrusted, but what it claims about its OS
only decides whether to ask VS Code to open a URL the host built from the
checked word.

## Files

- `manifest.ts`: the Look Up command and its menu item (macOS, note text).
- `protocol.ts`: the validated `lookUp` request: the word and whether the
  webview runs on macOS.
- `words.ts`: pure rules: trimming, one-word selections, word boundaries,
  the host's check, the Dictionary URL and where the Dictionary app is
  (`isMacClient`, `isLookUpPlatform`).
- `pointer-word.ts`: the word in the selection or under a point in the DOM.
- `webview.ts`: records the menu's word and registers the command.
- `host.ts`: answers the request: platform and word checks, then the URL.

## Services, events and settings

The webview half injects `editor`, `commands` and `rpc`; the host half, one
per note, injects `rpc` and the host service `navigation`. Neither provides
a service or listens to or emits kernel events. The webview command is
`editor:look-up`, behind `vscodian.markdown.lookUp` (context menu only; not in
the palette). `vscodian.markdown.plugins.lookUp.enabled` defaults to true. The
plugin needs VS Code's window (`needs: ["workbench"]`): its menu item
depends on VS Code's `isMac` context key, so a host without that window
keeps the plugin off.

## Limits and differences from Obsidian

- macOS only: the menu item needs VS Code's `isMac` (the window's own OS,
  also in a remote window), and the host opens nothing when neither the
  webview nor the host runs on macOS. In a remote window from a Mac the
  item works because it follows the webview's OS (above); that rests on
  reading VS Code's `openExternal` path, and has not been tried on a Mac.
- VS Code menus cannot name the word, so the item reads "Look Up", not
  macOS's "Look Up “word”"; it opens the Dictionary app rather than the
  popover beside the word.
- One word: a selected phrase gives way to the word under the pointer. A
  word split across differently styled runs (`un**believ**able`) is read as
  the run under the pointer. A hyphenated word splits at the hyphen when
  right-clicked (Unicode word boundaries); select it whole to look it up.
