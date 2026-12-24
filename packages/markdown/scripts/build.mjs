import { markdownLanguage } from "./markdown-language.mjs";
import { require as requireTs } from "tsx/cjs/api";
import { checkFirstViewInputs } from "./first-view-inputs.mjs";
import { staticGraph, outputOfEntry } from "./static-graph.mjs";
import { prismPlugin } from "./prism.mjs";
import { stripContributions } from "./strip-contributions.mjs";
import { featureChunks } from "./feature-chunks.mjs";
import { mergeEntryGraph } from "./merge-entry-graph.mjs";
import {
  foldedFeatureChunks,
  FIRST_VIEW_FILE,
  mergeFirstView,
} from "./merge-first-view.mjs";
// Builds VSCodian's assets into this package's dist/: the editor,
// diff and graph webviews, the vault and search workers, and the public API
// declarations. The extension host is bundled by the repository root
// (scripts/build.mjs there), which copies this dist/ into dist/markdown/.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import * as esbuild from "esbuild";
import { embedPdfStubs } from "../../../scripts/embedpdf-stubs.mjs";
const require = createRequire(import.meta.url);
const { firstViewFiles } = requireTs("./first-view-files.ts", import.meta.url);
const watch = process.argv.includes("--watch");
const shared = {
  bundle: true,
  sourcemap: true,
  minify: process.argv.includes("--production"),
  logLevel: "info",
  metafile: true,
};
await rm("dist", { recursive: true, force: true });
await mkdir("dist/webview", { recursive: true });
await copyFile(
  require.resolve("@embedpdf/engine-runtime-wasm32/embedpdf.wasm"),
  "dist/webview/embedpdf.wasm",
);
execFileSync(
  process.execPath,
  [require.resolve("typescript/bin/tsc"), "-p", "tsconfig.api.json"],
  { stdio: "inherit" },
);
// Separate builds, so the editor's chunks are shared with nothing else: the
// diff and graph pages would otherwise import them, and editor.js below.
const webview = {
  ...shared,
  outdir: "dist/webview",
  platform: "browser",
  format: "esm",
  splitting: true,
  target: "chrome120",
  // The PDF embeds run the engine in the editor's own thread (its page allows
  // no workers), so the engine's worker is left out of the lazy chunks.
  plugins: [
    prismPlugin,
    stripContributions,
    embedPdfStubs({ workerSource: true }),
  ],
};
/**
 * Leaves the import of every Lucide icon to the page: bundled with the editor,
 * those icons would join the module its few come from, and so the first load.
 */
const separateIcons = {
  name: "separate-icons",
  setup(build) {
    build.onResolve({ filter: /^\.\/lucide-icons$/ }, () => ({
      path: "./lucide-icons.js",
      external: true,
    }));
  },
};
const builds = [
  {
    ...webview,
    plugins: [...webview.plugins, markdownLanguage, separateIcons],
    entryPoints: { editor: "src/webview/main.ts" },
  },
  { ...webview, entryPoints: { diff: "src/webview/diff/main.ts" } },
  { ...webview, entryPoints: { graph: "src/webview/graph/main.ts" } },
  // Every Lucide icon, fetched by a base's first icon() (ui/lucide-icon.ts).
  {
    ...webview,
    splitting: false,
    entryPoints: { "lucide-icons": "src/webview/ui/lucide-icons.ts" },
  },
  // A blob worker cannot import a sibling chunk, so this file is one script.
  {
    ...webview,
    splitting: false,
    entryPoints: { "graph-layout": "src/webview/graph/layout-worker.ts" },
  },
  {
    ...shared,
    entryPoints: ["src/workers/vault.ts", "src/workers/search.ts"],
    outdir: "dist/workers",
    outExtension: { ".js": ".cjs" },
    platform: "node",
    format: "cjs",
    target: "node20",
  },
  {
    ...shared,
    // Separate host chunk: loadYaml() requires this only after a `---` fence.
    entryPoints: ["src/markdown/properties/yaml-runtime.ts"],
    outfile: "dist/yaml-runtime.cjs",
    platform: "node",
    format: "cjs",
    target: "node20",
  },
];
/**
 * After the editor build: list each feature's chunks (the host puts the first
 * view's in the page as modulepreload hints), fold the entry's static graph
 * into editor.js (scripts/merge-entry-graph.mjs), then the shared chunks the
 * first view's features load into first-view.js (scripts/merge-first-view.mjs)
 * and take the files it replaces from the lists.
 */
async function finishEditorBuild(result, options) {
  const workingDirectory = process.cwd();
  const chunksFile = "dist/webview/feature-chunks.json";
  const chunks = featureChunks({
    metafile: result.metafile,
    workingDirectory,
    distDirectory: "dist",
  });
  const firstView = firstViewFiles(chunks);
  const entry = outputOfEntry(result.metafile, "src/webview/main.ts");
  checkFirstViewInputs(
    result.metafile,
    staticGraph(result.metafile, entry),
    firstView.map((file) => path.posix.join("dist", file)),
  );

  const merge = {
    metafile: result.metafile,
    workingDirectory,
    directory: path.resolve("dist/webview"),
    build: {
      minify: options.minify,
      sourcemap: options.sourcemap,
      target: options.target,
    },
  };
  await mergeEntryGraph(merge);
  const folded = await mergeFirstView({ ...merge, files: firstView });
  await writeFile(
    chunksFile,
    JSON.stringify(
      foldedFeatureChunks(chunks, folded, `webview/${FIRST_VIEW_FILE}`),
    ),
  );
}
const inputs = new Set();
for (const options of builds) {
  if (watch) {
    await (await esbuild.context(options)).watch();
  } else {
    const result = await esbuild.build(options);
    if (options.entryPoints.editor) {
      await finishEditorBuild(result, options);
    }
    for (const input of Object.keys(result.metafile.inputs)) {
      inputs.add(input);
    }
  }
}
// Every bundled source file; scripts/third-party-notices.mjs reads it.
if (!watch) {
  await mkdir("artifacts", { recursive: true });

  // Fail loudly if setext Tab no-op was dropped (stale @workshop/markdown /
  // foreign worktree / skipped rebuild) — Host GUI BH-066 regression class.
  if (
    !watch &&
    ![...inputs].some((input) =>
      input.replaceAll("\\", "/").endsWith("plugins/editor/setext-indent.ts"),
    )
  ) {
    throw new Error(
      "webview bundle must include plugins/editor/setext-indent.ts (BH-066)",
    );
  }

  await writeFile(
    "artifacts/bundle-inputs.json",
    JSON.stringify([...inputs].sort(), null, 1),
  );
}
