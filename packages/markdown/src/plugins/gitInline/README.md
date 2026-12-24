# Inline git changes

Track changes in the rendered note, over the hunks of the Git change bars
(`gitGutter`): removed words struck through, added words and lines tinted, and
the old version of a changed table, code block or frontmatter shown above it.
Off by default; **VSCodian: Toggle Inline Git Changes** flips
`vscodian.markdown.plugins.gitInline.enabled`.

## How it works

- **Dependency.** Injects `gitDiff`, the service `gitGutter` provides, so it
  reads the same baseline and hunks and never asks git itself. With the bars
  off it is `pending` and draws nothing.
- **Prose.** A modified paragraph, heading or list is word-diffed
  (`src/shared/diff`). Added words get a mark decoration on the real text
  (`mw-gd-ins`); removed words are inline widgets (`<del class="mw-gd-del">`)
  where they were, which the caret skips and copying leaves out.
- **Rendered blocks.** Tables, code blocks, math and frontmatter render as one
  widget in Live Preview, where marks on the source would not show. All the
  changes in one block share one ghost above it: the committed block rendered
  through `render`, dimmed, with its changed words, rows or lines marked,
  labelled "Before · line N in HEAD" (N: the first changed committed line), and
  **Restore**. A block that only gained rows or lines shows "Added" instead: the
  block as it is, with the additions marked. Changed lines are tinted.
- **What one block is.** The top-level blocks the changes touch, committed or
  current: a change across two blocks, or in a list holding one, joins them
  under one ghost, and so does a table split or merged since the commit. A
  rewritten passage too long to mark word by word gets the same ghost. Tables
  with and without leading pipes count, ending where Live Preview ends them
  (`src/markdown/dialect/table-rows.ts`). A table or code block inside a quote
  or callout is not detected and gets none.
- **Removed blocks.** A block removed whole gets its own ghost, struck through,
  labelled "Removed", with its own **Restore**. Rows or lines removed from a
  block that is still there belong to that block's "Before".
- **Restore.** Puts everything its ghost stands for back in one undo step
  (`gitDiff.revert`), against a fresh diff. If one of those changes is no longer
  there as shown, nothing is written and the button stays usable.
- **Added lines.** Tinted with the diff editor's inserted-line colour. A
  **Show Diff** control on a changed line opens the same raw peek as the gutter.
  It does not take the click from a link, a checkbox, or a text selection.
- Decorations are rebuilt when the bars recompute and mapped through edits in
  between. Colours come from `src/webview/styles/git-diff.css`.

Turning it off removes every decoration and widget; the note is untouched.

## Files

- `manifest.ts`: switch (off by default).
- `decorations.ts`: word marks, removed-word widgets and ghost blocks.
- `groups.ts`: which changes share a ghost.
- `open.ts`: Show Diff control and click precedence.
- `webview.ts`: wiring.
- `gitInline.css`: the plugin's styles, bundled through `src/webview/styles/index.css`.
