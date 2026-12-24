# Settings from the Command Palette

Every setting of this extension can be changed without opening a settings file.

| Command | What it does |
|---|---|
| **VSCodian PDF: Open Settings** | Opens VS Code's Settings editor filtered to its settings (`@ext:t04dj14n9.vscodian-editor vscodian.pdf`). Also in the viewer's right-click menu and as **Settings…** in the **View…** picker. |
| **VSCodian PDF: Change Setting…** | Lists *all* of the extension's settings, grouped, with the current value and the description; picking one edits it by its type (below). |
| **VSCodian PDF: Toggle Smooth Scrolling** | Flips `view.smoothScrolling` (from what is in effect now, also when it followed the editor). |
| **VSCodian PDF: Toggle Keyboard Shortcuts** | Flips `keyboardShortcuts`. |
| **VSCodian PDF: Choose Toolbar Location…** | `toolbar.mode` (`chrome` status bar or `none`; `none` also hides the side panel's strip of controls). |
| **VSCodian PDF: Cycle Page Colors** | `pageColors` (Follow → Normal → Dark). Dark paper is drawn by the engine, on every page and tile (see `embedpdf-page-colors-patch.md`). |
| **VSCodian PDF: Set Default Zoom… / Page Layout… / Scrolling…** | `view.defaultZoom`, `view.pageLayout`, `view.scrollMode`. |

![VSCodian PDF: Change Setting… in the Command Palette](images/change-setting.png)

## How VSCodian PDF: Change Setting… edits

The list is generated from the extension's `package.json` (`contributes.configuration`), so a new setting appears in it
without code and it cannot drift from the Settings editor.

- **true/false**: toggles at once.
- **true/false/null** (smooth scrolling): On, Off, or *Follow the editor*.
- **a list of values**: a pick list with each value's description.
- **a number**: an input box that checks the manifest's minimum and maximum.
- **text**: an input box.
- **anything else** (the default zoom, which is a keyword or a percentage): opens the Settings editor on that setting;
  **VSCodian PDF: Set Default Zoom…** edits it.

## Same settings, no separate state

The commands read and write exactly the keys the Settings editor shows, and keep nothing of their own, so the two
always agree and open viewers follow the change as for any edit in the Settings editor. A command writes to the
**workspace** settings when the workspace already sets that key (a user-level value would be hidden behind it), and
to the **user** settings otherwise.
