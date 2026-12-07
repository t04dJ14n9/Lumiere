- Markdown: in a large vault, typing in a note no longer makes the vault do
  work again for views that show nothing new. With **Unlinked mentions**
  expanded in Backlinks, each typing pause read and parsed every note of the
  vault (about 3 to 4 seconds in a 10,000-note vault); now it reads only the
  notes that changed. The Vault Graph, the Tags view, the known-notes list
  that dims missing links as you type, and the Quick Switcher's list no
  longer rebuild after a pause that changed no file, link, alias, tag or
  property.
- Markdown: renaming a folder or a note that many links point to plans its
  link updates faster, in a large vault (a 1,000-note folder planned in about
  10 ms instead of 230 ms) and for a note with thousands of links (about 1 ms
  instead of 60 ms).
- Markdown: `[[^^` block suggestions keep the blocks they read once per vault,
  not once per open editor, and for at most 20,000 notes (about 100 MB). In a
  vault with more notes than that, the notes past the limit offer only their
  blocks that have an ID, as a note not yet read does.
