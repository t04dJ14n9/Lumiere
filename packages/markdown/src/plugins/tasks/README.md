# Tasks

Makes Markdown task checkboxes clickable in Live Preview and embedded notes,
like Obsidian. Commands toggle checklist status or cycle list/checklist form;
Mod+L toggles the status, Obsidian's default, in the editor's own keymap and
as a VS Code keybinding (in Cursor, where Cmd/Ctrl+L opens the chat, the
Cursor bridge keeps that key, so the keybinding is not active there). Cycle
List Checklist has no key. A line without a list
gets `- [ ] ` after its quotes and indentation. Selected lines move together,
as in Obsidian: every task is checked while any is open, and blank lines in
the selection are left alone. As in Obsidian, both commands are refused (no
edit) when any caret or selection touches a table's lines, including the end of a
table's last row.

## How it works

The inline renderer replaces task markers with widgets and gives each task
line `md-task-line` with its status in `data-task`. Any status other than a
space is checked, as in Obsidian: the checkbox shows a check. Only `[x]` and
`[X]` are done: their line is muted and its text struck through, in Live
Preview and in rendered blocks alike.
Rendered list items and checkboxes carry `data-task` too, so a CSS snippet can
style custom statuses (`[/]`, `[-]`) the way Obsidian themes do. A post-processor binds
checkboxes inside rendered blocks to their exact source lines. Local edits use
CodeMirror; embedded-note edits use validated RPC, and the host rechecks source
authorization and expected text before changing the native document. Pass/plugin
cleanup disables controls and removes listeners.

Inline checkbox mouse presses prevent native focus transfer. The click still
activates the checkbox, but the editor retains its caret focus when the toggle
replaces the widget. Toggle edits do not request selection or scrolling changes.

As in Obsidian 1.16.2, a task whose text opens with `#` (`- [ ] # Title`) is
drawn as a heading, in Live Preview and in rendered blocks. It is not one of
the note's headings: the outline and links do not list it.

## Files

- `manifest.ts`: enablement and checklist command contributions.
- `protocol.ts`: validated task-toggle request and boolean result.
- `host.ts`: resource authorization and native-document edits.
- `webview.ts`: inline renderer and checklist command registrations.
- `widget.ts`: inline checkbox widget and event lifetime.
- `post-process.ts`: rendered checkbox binding, local and embedded edit routing.
- `edits.ts`: pure expected-line edits and the table-cell-guarded checklist command.
- `status.ts`: a task line's class and `data-task` attribute, and which
  statuses are done.
- `../../../test/unit/tasks/status.test.ts`: checked boxes for every status,
  done styling for `[x]`, and `data-task` output.
- `tasks.test.ts`: pure edit and command units.
- `host.test.ts`: authorization, stale-line and handler lifecycle units.
- `tasks.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.

## Services, events and settings

Webview injects `editor`, `commands`, `livePreview` and `rpc`; host injects
the host service `hostDocuments`, `resources` and `rpc`. Provides no services. Listens to
`render/postProcess`; emits no kernel events. `vscodian.markdown.plugins.tasks.enabled`
defaults to true. Keys: the manifest contributes one keybinding, `ctrl+l` (Mac
`cmd+l`) for Toggle Checklist Status, active while the VSCodian editor has focus,
the plugin is on and the host is not Cursor (`!vscodian.markdown.isCursorHost`).
The webview also binds `Mod-l` in the editor's own keymap (not while the note is
read-only); in Cursor the Cursor bridge takes Cmd/Ctrl+L first, in capture phase,
and opens the chat. Cycle List Checklist is contributed without a key.

## Limits and differences from Obsidian

Preview-only tasks are disabled. Stale source lines reject edits, and embedded
sources must already be authorized by Resources. Text, saves and undo belong to
VS Code; exact interaction parity remains for the owner's manual pass. When
some selected lines have no box yet, the tasks among them keep theirs while
the others catch up; Obsidian 1.15 drops those tasks' boxes.
