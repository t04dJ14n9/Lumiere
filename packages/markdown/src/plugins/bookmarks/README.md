# Bookmarks

The **Bookmarks** view in the Lumiere activity-bar container lists the
bookmarks Obsidian keeps for the vault, in its groups, like Obsidian's
Bookmarks pane: click one to open the note, heading, block, file, folder or
link it saved. This part reads the bookmarks; adding, removing, renaming and
reordering them comes with Lumiere's writer for Obsidian's config files.

## How it works

The view reads `<config folder>/bookmarks.json` (`.obsidian`, or
`lumiere.markdown.obsidianCompat.configFolder`) through the
`obsidianConfigFiles` service of Obsidian Compatibility, which keeps the path
inside the vault and refuses a symbolic link out of it. The vault is the
active note's (or PDF's), else the first workspace folder's, found from the
root markers alone (`vaults.rootOf`): nothing is indexed for the view.
Starting the plugin registers the view and its click command and does
nothing else; the view starts collapsed, and the first time VS Code asks for
its rows the plugin finds the vault, watches the file and then reads it
(watching first, so a change during the read is read again). A change on
disk is read again; a read that finishes after a newer one is dropped; a file
that does not parse leaves the last bookmarks read in place, with a message
above them. When a note in another vault comes to the front, or the config
folder setting changes, the view shows that file instead and stops watching
the old one. Typing in a note does nothing here.

A click opens the bookmark in its own vault, whichever note is open: a note,
heading or block through `navigation.open` with the bookmark's subpath as
the link fragment (`Goals`, `^a1b2c3`), so the editor finds it in the note's
current text as a link does; any other file as VS Code opens it; a folder in
the Explorer; a URL through the same scheme checks and confirmation as a link
in a note (`shared/external-link.ts`). Each path is joined inside the vault
and authorized by the host before anything opens. A file or folder that is
gone keeps its row, marked **Missing** until the file changes. Saved searches
and graph views are listed and explain, on hover and on click, that Lumiere
cannot open them yet; types Lumiere does not know are listed as not
supported. The plugin runs from activation (it is not one of the window
features that wait for the first editor), so clicks work before any Lumiere
editor opens.

Each row's id is its bookmark's identity (type, path, URL or query, subpath,
title and the titles of its groups; `src/markdown/bookmarks/model.ts`), with
an ordinal for identical bookmarks, and `BookmarksTree.identity(row)` gives
it back: edits will find their bookmark by identity, never by position.

## Files

- `manifest.ts`: the view, collapsed in the Lumiere container, shown with
  Obsidian Compatibility on; on by default.
- `host.ts`: the window plugin: the view, the click command, following the
  active vault and the config folder.
- `file.ts`: one vault's `bookmarks.json`: read on demand, watched, last good
  items kept.
- `tree.ts`: the rows, their identities and what each click opens.
- `open.ts`: opening a bookmark, contained in its vault.

The parser and identities are pure, in `src/markdown/bookmarks/model.ts`.

## Services, events and settings

Injects `views`, `hostCommands`, `activeEditor`, `dialogs`, `navigation`,
`workspace`, `settings`, `vaults` (`rootOf` only) and `obsidianConfigFiles`;
provides nothing, emits and listens to no events. Registers
`lumiere.markdown.bookmarks.open` for row clicks (not in the palette).
Settings: `lumiere.markdown.plugins.bookmarks.enabled` (true, as Obsidian's
core plugin), and Obsidian Compatibility's `configFolder`.

## Limits and differences from Obsidian

- Read only for now: no Bookmark…, Bookmark all tabs, Unbookmark, groups,
  renaming, dragging or rename-following (the next part).
- Saved searches and graph views do not open: Lumiere has no search pane, and
  its graph cannot take saved options.
- A click opens in the current tab; there is no open in a new tab or to the
  right yet.
- The format of `bookmarks.json` and the rows' default labels (a note's name
  without `.md`, a heading or block shown beside it) are from knowledge of
  Obsidian 1.15, not read from its code or a saved file (docs/PARITY.md).
- With Obsidian Compatibility off the view is not shown.
- A note outside every workspace folder shows the first folder's bookmarks.
- A heading bookmark whose heading reads like a line fragment (`L2`) opens
  that line, and heading and block bookmarks land on the note's top when the
  Links plugin is off: both are how a link's fragment opens.
- The Quick Switcher does not list bookmarks.
