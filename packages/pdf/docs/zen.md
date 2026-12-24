# Zen mode

**VSCodian PDF: Enter Zen Mode** (`Ctrl+Alt+Z`, `Ctrl+Cmd+Z` on macOS, or *Zen Mode* in the viewer's right-click menu) reads
the PDF with nothing else on screen. It is VS Code's own Zen Mode, with the part a PDF needs added.

## What it does

- VS Code's **Zen Mode** hides the side bar, panels and status bar and goes full screen, using your `zenMode.*`
  settings, and puts everything back when it ends. The extension does not close or reopen anything itself.
- The status bar is hidden in zen, so PDF controls are **command palette / keyboard only** until zen ends, unless the
  viewer's side panel is open: the strip at its foot has the status bar's controls, and zen does not hide it.
  Slim and floating viewer bars were removed; `vscodian.pdf.toolbar.mode` is never changed for zen.
- **Exit**: `Ctrl+Alt+Z` again (`Ctrl+Cmd+Z`), **VSCodian PDF: Exit Zen Mode**, Escape Escape, or VS Code's own `Ctrl+K Z`
  (`Cmd+K Z` on macOS). VS Code binds Escape Escape to leave zen as well.

All of the PDF shortcuts are turned off by `vscodian.pdf.keyboardShortcuts`, these too.

## Settings that matter

- `zenMode.centerLayout` (VS Code's, default on) centres the editor and leaves wide margins, so the PDF is narrower
  than the screen. Turn it off to read edge to edge: `"zenMode.centerLayout": false`. The extension does not change
  it for you, because that would be a global setting changed behind your back.
- `zenMode.fullScreen`, `zenMode.hideStatusBar`, `zenMode.showTabs` as you like them.

## Limits

- VS Code has no API to ask whether zen is on. The extension uses two commands chosen by the `inZenMode` context key,
  and the viewer watches the window: when a full-screen zen ends some other way (`Ctrl+K Z`, the Command Palette),
  it clears its zen flag by itself.
- A web page inside VS Code cannot go full screen itself (VS Code does not allow it), which is why the extension
  builds on Zen Mode instead.
- **Not verified in Cursor.** The real-VS Code spec (`packages/pdf/test/vscode/zen.spec.ts`) passes in VS Code on
  macOS: the palette commands and `Ctrl+Cmd+Z` enter and leave zen, and Go to Page works in it. Escape Escape leaves
  zen there too, but VS Code's own binding would do that alone, so the spec cannot tell the PDF's binding works. VS
  Code 1.141 on Linux was tried before the floating bar was removed. Cursor has its own panes in zen; they were not
  tried.
