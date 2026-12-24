# Projects

Open the shared resource map, a project overview or a project log in one
click. This VSCodian view follows the llm-wiki-para folder layout. It gives
Obsidian users a compact alternative to expanding folders in File Explorer.

## How it works

The host looks for a resource map or vault settings in each workspace folder
and picks up vaults already indexed by the editor. It groups matching paths
by vault and project. A click resolves the selected row against the current
vault index before opening the file. Edits to note text leave the tree alone.

## Files

- `manifest.ts` contributes the Projects view in the VSCodian sidebar.
- `host.ts` discovers roots and shows the view while it has rows.
- `model.ts` picks eligible files and orders projects and their children.
- `tree.ts` builds the translated rows and resolves clicks to indexed files.

## Services and settings

The host injects `workspace`, `vaults`, `views` and `hostCommands`. It listens
to `vault/resolved` and workspace folder changes to discover vaults. Each
workspace index also signals exclusion changes through `onDidResolve`, even
while all rows are hidden. The host publishes no services or events. The
setting `vscodian.markdown.plugins.projects.enabled` controls the view.

## Scope

**Resources** opens `resources/moc.md`. Active projects live in
`projects/<name>/` and archived projects in `archives/<name>/`. Each project
can show `overview.md`, `moc.md`, `tasks.md`, `todo.md`, `log.md`,
`decisions.md` and `facts.md`, in that order. Missing and excluded files stay hidden. Use the map or Quick
Switcher to reach individual notes. The view leaves every file on disk
unchanged.
