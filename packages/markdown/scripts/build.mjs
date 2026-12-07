import { prismPlugin } from "./prism.mjs";
import { featureChunks } from "./feature-chunks.mjs";
import { mergeEntryGraph } from "./merge-entry-graph.mjs";
// Builds Lumiere's assets into this package's dist/: the editor,
// diff and graph webviews, the vault and search workers, and the public API
// declarations. The extension host is bundled by the repository root
// (scripts/build.mjs there), which copies this dist/ into dist/markdown/.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import * as esbuild from "esbuild";
import { embedPdfStubs } from "../../../scripts/embedpdf-stubs.mjs";
import {
  excludedImportChain,
  sidePageExcludedPackages,
} from "../../../scripts/bundle-checks.mjs";
const require = createRequire(import.meta.url);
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
  plugins: [prismPlugin, embedPdfStubs({ workerSource: true })],
};
const builds = [
  { ...webview, entryPoints: { editor: "src/webview/main.ts" } },
  { ...webview, entryPoints: { diff: "src/webview/diff/main.ts" } },
  {
    ...webview,
    entryPoints: {
      graph: "src/webview/graph/main.ts",
      "graph-layout": "src/webview/graph/layout-worker.ts",
    },
  },
  // The File Properties view's page: the Properties sheet, loaded only when
  // the view is shown, and without the editor (checked below).
  {
    ...webview,
    entryPoints: { fileProperties: "src/webview/fileProperties/main.ts" },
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
 * view's in the page as modulepreload hints), then fold the entry's static
 * graph into editor.js (scripts/merge-entry-graph.mjs).
 */
async function finishEditorBuild(result, options) {
  const workingDirectory = process.cwd();
  await writeFile(
    "dist/webview/feature-chunks.json",
    JSON.stringify(
      featureChunks({
        metafile: result.metafile,
        workingDirectory,
        distDirectory: "dist",
      }),
    ),
  );
  await mergeEntryGraph({
    metafile: result.metafile,
    workingDirectory,
    directory: path.resolve("dist/webview"),
    build: {
      minify: options.minify,
      sourcemap: options.sourcemap,
      target: options.target,
    },
  });
}
/**
 * The File Properties page loads in the side bar while a note is open, so it
 * must not carry CodeMirror, whose editor code is the editor page's. Judged
 * by what the outputs hold, as the extension host's check is.
 */
function checkSidePage(metafile) {
  for (const output of Object.values(metafile.outputs)) {
    if (!output.entryPoint) {
      continue;
    }
    const chain = excludedImportChain({
      inputs: metafile.inputs,
      entry: output.entryPoint,
      bundled: Object.fromEntries(
        Object.values(metafile.outputs).flatMap((part) =>
          Object.entries(part.inputs),
        ),
      ),
      packages: sidePageExcludedPackages,
    });
    if (chain) {
      throw new Error(
        `The File Properties page must not include CodeMirror, but it reaches ${chain.at(-1)} through:\n  ${chain.slice(0, -1).join("\n  -> ")}`,
      );
    }
  }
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
    if (options.entryPoints.fileProperties) {
      checkSidePage(result.metafile);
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
