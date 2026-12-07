// The editor uses two lang-markdown exports. Tree-shake those together before
// splitting the feature graph: otherwise the unused HTML completion imports
// pull autocomplete into a shared chunk that the entry must evaluate.
import path from "node:path";
import * as esbuild from "esbuild";

export const markdownLanguage = {
  name: "markdown-language",
  setup(build) {
    build.onLoad(
      { filter: /[/\\]@codemirror[/\\]lang-markdown[/\\]dist[/\\]index\.js$/ },
      async ({ path: file }) => {
        const resolveDir = path.dirname(file);
        const result = await esbuild.build({
          absWorkingDir: resolveDir,
          stdin: {
            contents:
              'export { markdownLanguage, insertNewlineContinueMarkupCommand } from "./index.js";',
            resolveDir,
          },
          bundle: true,
          format: "esm",
          write: false,
          sourcemap: "inline",
          plugins: [
            {
              name: "keep-shared-dependencies",
              setup(inner) {
                inner.onResolve(
                  { filter: /^[^./]/ },
                  async ({ path: specifier }) => {
                    const { sideEffects, errors } = await build.resolve(
                      specifier,
                      { resolveDir, kind: "import-statement" },
                    );
                    return {
                      path: specifier,
                      external: true,
                      sideEffects,
                      errors,
                    };
                  },
                );
              },
            },
          ],
        });
        return { contents: result.outputFiles[0].text, resolveDir };
      },
    );
  },
};
