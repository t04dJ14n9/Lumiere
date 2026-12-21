# Marp

Detects a Marp deck (`marp: true` in the opening frontmatter) and bridges to VS Code's preview and to Marp for VS Code's export.

## How it works

The same check Marp uses decides whether the note is a deck, and sets `vscodian.markdown.isMarp`. Open Marp Preview to the Side runs `markdown.showPreviewToSide`. Export Marp Slide Deck shows the file in a text editor and then runs `markdown.marp.export`. In an untrusted workspace export is refused. If Marp for VS Code is not installed, export offers to search Extensions for `marp-team.marp-vscode`. Toggle Marp inserts or flips `marp: true` and leaves the rest of the frontmatter. With `vscodian.markdown.marp.open` set to `textEditor`, opening a deck in this editor sends it to the text editor unless Keep Marp Deck in VSCodian remembered that file.

## Files

- `host.ts`: commands, the context key, and the text-editor redirect.
- `actions.ts`: preview, export, toggle and keep.
- `redirect.ts`: the pure redirect decision.
- `keep.ts`: the per-workspace allow list.
- `manifest.ts`: commands and `marp.open`.

## Services, events and settings

- Requires the host services `hostDocuments`, `hostCommands`, `clipboard`, `dialogs`, `activeEditor`, `settings`, `workspace`, `storage` and `extensions`. Optionally uses `editors`.
- Listens to `editor/opened` and `editor/activeChanged`.
- Sets `vscodian.markdown.isMarp` (cleared when the plugin stops).
- Command: `vscodian.markdown.marp.keepInWorkshop` (**Keep Marp Deck in VSCodian**) remembers the deck and reopens it in this editor.
- Setting: `vscodian.markdown.marp.open` (`workbench` or `textEditor`, default `workbench`).
- Setting: `vscodian.markdown.plugins.marp.enabled`.

## Limits and differences from Obsidian

- Slide dividers, directive chips and Marp themes are not drawn in this editor. Preview and export belong to VS Code and Marp for VS Code.
- There is no default keybinding. Ctrl+K V stays with VS Code's preview.
