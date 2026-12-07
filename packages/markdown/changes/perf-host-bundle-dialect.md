- The extension host no longer bundles `@codemirror/view`,
  `@codemirror/language` and `@codemirror/lang-markdown`. `table-cell.ts`
  imported the parser from the `./dialect` barrel, which re-exports
  `language.ts` (it builds a `Language` when the module runs), and the task
  checkbox handler reaches `table-cell.ts`. It now imports `./dialect/parser`,
  the same parser object, so the production host bundle drops from 1,052,820 to
  886,556 bytes. `scripts/build.mjs` now fails when the host bundle holds
  code from any of the three, and prints the import chain.
