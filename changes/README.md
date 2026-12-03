# Unreleased changes

Each pull request that changes what users see adds one file here, named
after its branch (`changes/fix-pdf-keyboard.md`), with its CHANGELOG.md
entries: one or more `- Markdown: …` or `- PDF: …` bullets, wrapped as in
CHANGELOG.md. A package's own changelog takes its entries the same way, from
`packages/<package>/changes/`.

No pull request edits a CHANGELOG.md, so none conflicts with another. The
release folds these files into the changelogs and deletes them:
`pnpm changelog X.Y.Z` (see AGENTS.md, Releasing).
