# Document

Keep Markdown edits, saving and undo shared across editor panels. This replaces
Obsidian's file authority with VS Code's native TextDocument and history.

## How it works

The host retains one session per native document. It rebases incoming collaborative
edits, applies them through the workbench and broadcasts authoritative changes.
The webview connection buffers updates until CodeMirror attaches, owns input
grouping and synchronizes without keeping a second undo stack. Before flushing,
it runs strict draft commit participants; invalid drafts reject saving. Session
queues serialize edits and host actions, while logical grouping coordinates native
undo steps. All registrations and synchronizers follow their context/view lifetime.

An undo group names the note's state before and after each step by its
immutable CodeMirror `Text`, and compares states by content only when Undo or
Redo runs, so a pushed edit hashes nothing. Native undo gives the document a
new version, so only content can show that a step's start was restored. The
session's successive texts are derived from each other by the recorded changes
(even a host rewrite's), so they share every unchanged part: a checkpoint costs
about what its step changed, and comparing two of them skips what they share.

If a panel receives updates against a version it never reached (a broadcast it
missed), it asks the host for the revision log from its own version (`catchUp`)
and applies it like any other update. Unsent local edits are rebased over it,
and edits the host already took are confirmed, never dropped or applied twice.

A push or catch-up that times out (a busy extension host) or an edit the
workbench refuses is not the end of sync: the panel keeps the unsent edits,
says so in its status line, and tries again after 0.5 s, doubling up to 8 s.
Sending again is safe because the host drops updates it already took. A slow
host is waited for as long as it takes, but one that refuses the edit 8 times
in a row (about 30 s) is given up on, like any other failure: the panel and the
note have diverged, so the panel stops syncing, shows the error and turns
read-only so no more typing is lost.
`Session.flush(origin)` rejects only when `origin`, the panel asking, cannot
flush: another panel of the same note that cannot answer does not make Save,
Undo or Redo fail. The panels have 1.2 s to answer, together, because VS Code
gives all of a save's listeners one 1.5 s budget and stops calling one that
keeps overrunning it. A native save flushes twice, in the `document/willSave`
listener (the event bus logs a listener's failure and goes on) and again after
every listener has run (a failure there rejects the save), so both take their
deadline from the moment the save began: the second flush gets only the time
the first left.

When that deadline passes with a panel's edits still unapplied, the host cancels
the panel's flush. The panel then stops showing "Syncing…" and reports `unsaved`,
and the host shows a VS Code status message ("<note> is not saved yet…") until
every such panel reports that its edits landed or closes (`unsaved-notice.ts`).
A refused edit is not landed: the panel keeps it and retries, and the message
stays. The save itself goes on without the edits, as it did before.

While a panel has a note open and the note is dirty, the host saves it 2 s
after the last edit, as Obsidian does (`autosave.ts`). The countdown lives with
the session's registry entry, which `release` drops with the last panel, so
closing cancels it; each edit restarts it. When it ends the host reads the settings again and saves
through `Session.save`, so VS Code still does the write and owns conflicts.
While the note is in the active tab the write is VS Code's Save Without
Formatting, after the panels' typing is flushed, so format-on-save, trimming and
code actions do not run while the reader types. A note that is not in the active
tab is saved with `TextDocument.save()`, which VS Code treats as a manual save
and which runs them. Save, `:w` and Close always run them. A failed save is not
retried: VS Code reports it (a file changed on disk becomes its conflict dialog)
and the next edit starts a new countdown. A countdown that ends while a save
that same `Autosave` started is still running waits for it and then saves what
came after. That wait is the autosave's own flag, so it does not see a save
begun elsewhere: a Save command (which runs under `Session.withAction`, a queue
the autosave does not use) or VS Code's own. A note whose last panel closed and
that is opened again gets a new `Autosave`, which knows nothing of the old
one's save. For overlapping saves `saveDocument` (`save.ts`), which
`Session.save` runs, does this much: it asks VS Code to save and, if VS Code
answers false while the note is still dirty or untitled, waits up to 2 s for VS
Code's saved event for that note, reporting success if it arrives and failure
if not. It does not queue or order the saves.

## Files

- `manifest.ts`: core plugin identity and runtime surfaces.
- `api.ts`: session, webview document, grouping and typed event contracts.
- `protocol.ts`: schemas for edit pushes, updates and flush requests.
- `host.ts`: shared session references and native change/save subscriptions.
- `session.ts`: authority, edit queues, broadcasting and native history actions.
- `save.ts`: native save completion and overlapping-save handling.
- `autosave.ts`: the 2 s save countdown of an open, dirty note.
- `unsaved-notice.ts`: the status message for edits a save went on without.
- `undo-groups.ts`: logical groups over native history, each step named by its texts.
- `webview.ts`: connection service and update/flush registrations.
- `view-connection.ts`: buffered attachment, strict flush and synchronizer lifetime.
- `sync.ts`: CodeMirror collaborative send/receive and flush coordination.
- `typed-burst.ts`: holds a Vim insert's typing back so one burst is one native undo step.
- `input-annotation.ts`: shared webview edit-group annotation.
- `input-groups.ts`: plain typing, composition and Vim grouping boundaries.
- `input-groups.test.ts`: adjacency/timing/selection and explicit/remote boundaries.
- `flush.test.ts`: strict draft errors and participant removal.

## Services, events and settings

Host injects the host services `hostDocuments`, `hostCommands`, `settings`, `dialogs` and `activeEditor`, plus provides `documents`; webview injects `rpc` and
provides `document`. Host listens to `document/willSave`, emits
`document/changed` and serially dispatches `document/willSave` for native saves.
Webview emits `document/syncStatus` and sends the `unsaved` notification. This core plugin has no enablement switch
and no settings of its own; it reads two through `settings.forNote`:
`vscodian.markdown.editor.autosave` (default `true`; declared with the editor
plugin's settings and shown only where there is a workbench) and VS Code's
`files.autoSave` for Markdown files. Autosave runs only when the first is on and
the second is `off`; any other `files.autoSave` mode means VS Code saves the
note itself, and a second saver would only race it.

## Limits and differences from Obsidian

The TextDocument owns saving, EOL and undo. Wire positions are LF-normalized
UTF-16 offsets. A view must attach before it can flush, and a stale/invalid
update is checked against native authority rather than overwriting the document.

Typing in a Vim insert is held in the webview after its first key, and the first
key after each flush (a save, undo or close) is sent at once. The host's answer
to each push says whether the next keys may wait: only while a close would still
ask to save them, that is while the note is dirty, no save is under way and the
note has no other tab. A held burst reaches the document when the typing pauses
for a second, once insert mode ends, or at most 1.5 seconds after the last send,
under VSCodian's 2 s autosave delay so a long insert is not saved mid-typing (VS
Code's own `files.autoSave` keeps its own timer). Until then the document, a
second panel and anything that reads the file do not show it, a window reload or
crash loses it, and VS Code's Undo or Save Without Formatting from the Edit menu
or the Command Palette does not see it (Ctrl/Cmd+Z and Ctrl/Cmd+S in the note
flush it first).

`document/changed` also carries optional original-source native edits so marker
providers can preserve ranges between disjoint changes, including CRLF offsets.

The unsaved message is a VS Code status message, not a notification: the
extension cannot dismiss a notification, and a status message clears when the
edit lands. Obsidian's own behaviour for this case was not checked against a
running app.

Only a note with a panel open is autosaved, and an untitled note never is,
since saving it asks where to put it.

A note with unsaved text whose file another program rewrites is not reloaded by
VS Code: it keeps the unsaved text and reports a conflict when saving. A host
that owns the files can merge instead, as Obsidian does, with
`mergeDiskChange` (`shared/document/merge.ts`), a line-based three-way merge
in which the unsaved lines win where both changed the same lines
(`diskChangeConflicts` says when); the session then only records the merged
text as the document's. No host on `main` does: the one that did is on the
`hosts-snapshot-2026-11-21` branch.
