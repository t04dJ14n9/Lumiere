# Smart lists

Continues and exits Markdown list markup while editing, corresponding to
Obsidian's Smart lists setting.

## How it works

The plugin registers an owned Enter/Shift+Enter keymap. Enter continues
bullets, numbers (renumbering the rest of an ordered list), quotes and tasks
(a new task starts unchecked), keeping the spaces before the caret; at the
end of an item with sub-items it adds the first of them, or, while they are
folded, the item's next sibling after them (as in Obsidian 1.16.2, a sub-item
is at least one tab or four spaces deeper); on an
empty item it leaves the list, or moves a nested item out one level (a task
keeps its box); on an
empty quoted line it steps out one quote level; on an item's continuation
line it starts the next item (a quote, code, math or table inside the item
goes on as itself instead). Inside code, math, frontmatter and HTML or comment
blocks Enter only breaks the line, keeping the quotes around the block.
Shift+Enter breaks the line inside the block:
the new line keeps the quotes and lines up with a list item's text.
With several carets (read in Obsidian 1.16.2) Enter continues at every caret or
at none. If each caret follows a line's indentation, quote markers or list
marker, each adds an item or quoted line there, ordered lists count on, an empty
item or quoted line is left instead, and all of it is one undo step. Otherwise,
or with any selection, every caret gets a plain line break with the line's
indentation. Shift+Enter, and Enter with the main caret in code, math or a
table, keeps the quotes and lines up with the item's text at every caret, or,
if one caret cannot, breaks every line with no indentation.
Vim's `o` and `O` open a line that continues the list or quote, and leave the
line they open from as it is, even where it is an empty item or quoted line.
Backspace has no list, quote or heading rule: after a marker it removes one
character, as in Obsidian 1.16.2.
An edit inside an ordered list numbers it again (`renumber.ts`), in the same
undo step; opening a note or editing elsewhere leaves its numbers alone. A line
of text right under an item continues it and does not split the list. A list
whose items are deleted, lose their numbers or move out a level still starts
where it did, as does what such an item cuts off the end of it. The list logic
builds on
lang-markdown's continuation command, which works because the dialect shares
lang-markdown's language data. Disabling the plugin removes the keymap
without changing the document. The list rules were measured in Obsidian
(`docs/OBSIDIAN_KEYS.md`).

Pasting a list item where only a list marker is before the caret or selection
keeps one marker, as in Obsidian 1.16.2: the line's marker stays and the pasted
one goes, a pasted checkbox takes the place of the line's, and the other pasted
lines stay as they are, ordered ones numbered again (`paste.ts`). Inside a fence,
frontmatter and other literal blocks (not indented code) the paste is left as it
is.

Lines pasted into a quote or callout stay in it, as in Obsidian 1.16.2: each
line after the first gets as many `>` markers as come before the caret (a blank
line gets them without a space), and text left after a final line break keeps
its quote. Nothing is added where the `>` is text (in code outside a quote),
where the later pasted lines carry their own markers and the first none, or
where the selection reaches a line quoted to another depth. Obsidian does this
whatever Smart lists says; here it is part of this plugin.

## Files

- `manifest.ts`: enablement and empty configuration schema.
- `commands.ts`: Enter and Shift+Enter commands.
- `multi-enter.ts`: the same keys with several carets.
- `item-enter.ts`: the next item from an item's continuation line.
- `child-enter.ts`: Enter at the end of an item with sub-items.
- `paste.ts`: pasting into a list item or a quote.
- `vim-open.ts`: the line Vim's `o` and `O` open.
- `webview.ts`: owned keymap registration.

## Services, events and settings

Injects `editor`; provides no service and listens to/emits no kernel events.
While it runs it sets the `smartListsOn` editor facet
(`src/markdown/smart-lists.ts`), which makes the formatting plugin's Swap
Line Up and Down move list items whole, as Obsidian's Smart lists setting
does.
`vscodian.markdown.plugins.smartLists.enabled` defaults to true. Enter and
Shift+Enter are the only bindings; no palette commands. In a read-only editor
they do not continue a list.

## Limits and differences from Obsidian

Tab/Shift+Tab indentation belongs to Editor. Editor-wide indentation settings remain
owned by Editor; this plugin does not override them.
