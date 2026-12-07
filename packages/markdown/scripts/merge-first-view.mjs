// Folds the shared chunks every note's first view loads into one file,
// first-view.js.
//
// After the editor's own static graph is folded into editor.js
// (merge-entry-graph.mjs), the first view's features still import ~17 small
// shared chunks (a median of about 1 KB) that two or more of them share. Each
// is a request through VS Code's webview resource loader, about 0.5 ms each,
// queued behind the others. They are one file here.
//
// The chunks are those of a note without frontmatter's first view, so the
// Properties sheet's own (the YAML runtime and markdown-it) stay out. A chunk
// is carried by a feature along with everything it imports, so these import
// each other and editor.js only: folding them makes no cycle. Features keep
// importing the shared code, now from first-view.js, which re-exports every
// export of every folded chunk under a name made from the chunk's. Module
// identity is unchanged: each module still exists once.
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  bundleFolded,
  reexports,
  redirectImports,
} from "./merge-entry-graph.mjs";

export const FIRST_VIEW_FILE = "first-view.js";
const SHARED_CHUNK = /^webview\/(chunk-[\w-]+\.js)$/;

/**
 * The feature chunk lists with every file in `folded` replaced by `file`,
 * once, where the first of them stood.
 */
export function foldedFeatureChunks(chunks, folded, file) {
  const gone = new Set(folded);
  return Object.fromEntries(
    Object.entries(chunks).map(([id, files]) => [
      id,
      [...new Set(files.map((name) => (gone.has(name) ? file : name)))],
    ]),
  );
}

/**
 * Rewrites the editor build's output in `directory` (dist/webview).
 * `files` are the first view's files as the chunk lists name them (relative to
 * dist), of which the shared chunks are folded; `metafile` is the build's, as
 * for mergeEntryGraph. Returns the files folded, to take from the lists.
 */
export async function mergeFirstView({
  metafile,
  workingDirectory,
  directory,
  files,
  build,
}) {
  const names = files.flatMap((file) => SHARED_CHUNK.exec(file)?.[1] ?? []);
  if (names.length < 2) {
    return [];
  }
  const folded = new Set(names);
  const { outputs } = metafile;
  const chunks = Object.keys(outputs)
    .map((key) => ({
      key,
      file: path.relative(directory, path.resolve(workingDirectory, key)),
    }))
    .filter((chunk) => folded.has(chunk.file));
  const bare = chunks.filter((chunk) => !outputs[chunk.key].exports.length);
  const merged = await bundleFolded({
    build,
    directory,
    outputFile: FIRST_VIEW_FILE,
    // A chunk with no export is there for its effects: still evaluated.
    contents: [
      ...bare.map((chunk) => `import"./${chunk.file}";`),
      ...reexports(chunks, outputs),
    ],
    isFolded: (specifier) => folded.has(specifier.slice(2)),
  });
  const code = merged.outputFiles.find((output) => output.path.endsWith(".js"));
  const outside = [
    ...code.text.matchAll(/from\s*"\.\/([^"]+)"|import\s*"\.\/([^"]+)"/g),
  ]
    .map((match) => match[1] ?? match[2])
    .filter((file) => file !== "editor.js");
  if (outside.length) {
    throw new Error(
      `${FIRST_VIEW_FILE} would import ${outside[0]}, not folded`,
    );
  }

  // What is left in the directory: the entry graph's chunks are gone already.
  for (const name of await readdir(directory)) {
    if (name.endsWith(".js") && !folded.has(name)) {
      const source = await readFile(path.join(directory, name), "utf8");
      const next = redirectImports(source, folded, FIRST_VIEW_FILE);
      const leftover = [...folded].find((file) => next.includes(`"./${file}"`));
      if (leftover) {
        throw new Error(`${name} still imports ${leftover}, which was folded`);
      }
      if (next !== source) {
        await writeFile(path.join(directory, name), next);
      }
    }
  }
  for (const output of merged.outputFiles) {
    await writeFile(output.path, output.contents);
  }
  for (const chunk of folded) {
    await rm(path.join(directory, chunk), { force: true });
    await rm(path.join(directory, `${chunk}.map`), { force: true });
  }
  return files.filter((file) => SHARED_CHUNK.test(file));
}
