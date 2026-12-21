# Inspect layout (plugin id `inspectLayout`; no command, no setting)

While a diagram or an image is open in its **Inspect** dialog, or the Vault
Graph is open, VS Code's primary side bar, secondary side bar and panel (the
bottom area with Output, Terminal and Problems) are closed, so the view has
the window's width and height. When the view finishes, the parts that were open
come back. Obsidian has no counterpart: this is about VS Code's window, not
the note.

## How it works

The window has one record of what VSCodian closed. The first Inspect view to
open starts the closing; the last to finish starts the opening. Two views open
at once (two notes' dialogs, or a dialog and the graph) share that record and
the parts are not measured again; a view that opens while another finishes
waits for the opening to stop and keeps what was not yet opened.

VS Code does not tell an extension whether a part is open, so the plugin finds
out by measuring. The note's or the graph's webview is the measure: for each
part in turn (side bar, secondary side bar, panel) the host reads the view's
`innerWidth` and `innerHeight`, runs the part's close command, and asks for
the size once it differs, which the webview answers at its next `resize` or,
when none comes within 200 ms (the part was already closed), as it is. A part
is recorded as open if the view grew in either direction (a panel at the
bottom gives height, one at the side gives width). Closing is one command per
part: `workbench.action.closeSidebar`, `closeAuxiliaryBar` and `closePanel`.

To open a part again, the host toggles it (`toggleSidebarVisibility`,
`toggleAuxiliaryBar`, `togglePanel`) and checks the view got smaller. If it got
bigger, the toggle closed a part the reader had opened again meanwhile, and the
host toggles it back. Opening the secondary side bar or the panel focuses it, so
the editor group gets the focus back afterwards
(`workbench.action.focusActiveEditorGroup`).

The dialog or the graph opens first. The closing runs beside it: a dialog
announces itself on the page's document after `showModal()`, a graph's page
after its first `ready`. Nothing runs at startup; the webview half only
answers questions and listens for those announcements.

How each way of finishing opens the parts again:

- **A dialog closes** (its button, Escape, the backdrop, Open image file): the
  dialog's one `close()` announces it, and the host measures the reopen as
  above.
- **The note closes, or its webview starts over:** the host sees the panel
  close (`editor/closed`) or start again (`editor/ready`), and ends that
  panel's view. The webview is gone, so there is nothing to measure.
- **The graph's panel is disposed (or the plugin stops):** the session ends
  its view. Its page is gone.
- **The note's tab moves to another group** (or window position): this does not
  finish anything. The webview lives on with its dialog open and the parts stay
  closed until the dialog closes.

With no webview left to measure, a toggle cannot be checked, and one could
close a part the reader opened again. The host opens each part measured as open
with `workbench.action.focusSideBar`, `focusAuxiliaryBar` or `focusPanel`
instead: they open a part that is closed and leave an open one open.

**Fallback.** If the webview never answers (or it is gone before it could),
the parts it could not measure are closed anyway and stay closed at the finish.
Nothing was measured as open, and a part the reader had closed before the view
opened must not be opened. A part measured before the webview stopped answering
keeps its measured result, and a part measured as open comes back even when the
webview is gone at the finish.

Zen Mode is not used. It has no command that enters it (only one that toggles
it, which would switch off a Zen Mode the reader is already in), and its
defaults (`zenMode.centerLayout`, `zenMode.fullScreen`) narrow the editor and
go full screen. Only the commands above and the focus command ever run
(`parts.ts`, pinned by a test).

## Files

- `manifest.ts`: the core plugin; no command, setting or switch.
- `api.ts`: `ViewSize`, `ViewMeter` and the `inspectLayout` service.
- `protocol.ts`: the note's RPC (the host's `size` and `change` questions, the
  webview's `opened` and `closed`) and the two time limits.
- `parts.ts`: the three parts and their commands.
- `decision.ts`: whether a part was open, from the view's size before and after.
- `layout.ts`: the window's record, the queue, closing and opening.
- `meter.ts`: a view measured over an RPC endpoint; an unanswered question is
  an unknown size.
- `host.ts`: the window-level half: serves every note panel and provides the
  service.
- `webview.ts`: the note's half: relays the dialogs' announcements.
- The webview code shared with the graph's page is in `src/webview/ui/`:
  `inspect-view.ts` (the announcements) and `view-size.ts` (answering sizes).

## Services, events and settings

The host half injects `editors` and the host service `hostCommands`, provides
`inspectLayout` (used by the Vault Graph), listens to `editor/opened`,
`editor/closed` and `editor/ready`, and emits nothing. The webview half injects
`rpc`. No setting: it is a core plugin, always on where notes are drawn (the
`obsidian` preset), and not in the `minimal` preset's webview.

## Limits and known differences

- **A note in a separate VS Code window.** The commands close the main
  window's side bars and panel, but the note's window does not change size, so
  every part measures as not open. The parts stay closed when the view
  finishes: reopen them with their usual keys. The same holds in any layout
  where the room a closed part frees does not go to the view.
- A part is reopened only if the view grew when it was closed. The measure is
  the view's size, so a window resize in the same 200 ms can mislead it.
- Closing is one part at a time, so a part that was already closed costs the
  200 ms wait for a resize that never comes: all three can take about 0.6 s.
  The dialog is already open and never waits for it.
- A panel's size and a side bar's width come back as VS Code remembers them;
  VSCodian does not restore them itself. Editor groups are never maximized or
  rearranged.
- **A maximized panel comes back open but not maximized.** It hides the editor,
  so only the Vault Graph can be opened while it is maximized; VS Code 1.148
  un-maximizes the panel then (checked in a real window), and VSCodian does not
  maximize it again.
- A Vault Graph tab behind another keeps the parts closed until it is closed.
  The graph's page needs WebGL 2: where it cannot draw, it never reports
  `ready` and no part is closed.
- **A part that could not be measured stays closed.** If the webview does not
  answer while the view opens, VSCodian cannot tell whether the part was open,
  so it does not reopen it at the finish, even one that was open. Reopen it
  with its usual keys.
