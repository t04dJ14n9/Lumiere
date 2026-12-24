// The PDF viewer page's files, built into `out`: viewer.js (with the engine's
// worker inside it) and viewer.css (with the codicon font beside it) and
// embedpdf.wasm, the engine the viewer loads at runtime. Built into
// dist/webview for the extension (scripts/build.mjs).
import { copyFile, cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { embedPdfStubs } from "../../../scripts/embedpdf-stubs.mjs";
import { engineWorkerSource } from "./engine-worker.mjs";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));

/**
 * esbuild options for viewer.js.
 * @param {{ out: string, production: boolean }} options
 * @returns {import('esbuild').BuildOptions}
 */
export function viewerBuild({ out, production }) {
  return {
    bundle: true,
    metafile: true,
    sourcemap: !production,
    minify: production,
    logLevel: "info",
    entryPoints: [path.join(root, "src/webview/main.tsx")],
    outfile: path.join(out, "viewer.js"),
    platform: "browser",
    format: "iife",
    target: "chrome120",
    jsx: "automatic",
    // The codicon font, next to viewer.css, which refers to it relatively.
    loader: { ".ttf": "file" },
    assetNames: "[name]",
    // The engine's worker is VSCodian's own (src/engine-worker), a string in
    // viewer.js that becomes a blob worker, and so is its host in the page's
    // thread: EmbedPDF's own worker and in-thread transport are stubbed. Its
    // wasm is the bytes the viewer fetches from the URL the host provides:
    // only the pieces of the engine that would look for their own files need
    // a stub.
    plugins: [
      embedPdfStubs({ workerSource: true, inlineTransport: true }),
      engineWorkerSource({ production }),
    ],
    define: {
      "process.env.NODE_ENV": JSON.stringify(
        production ? "production" : "development",
      ),
    },
  };
}

/**
 * esbuild options for PDF.js, which the viewer loads only when a link needs it
 * (src/webview/pdfjs.ts): the library (a script that sets `vscodianPdfJs`) and
 * its worker, both from the legacy build.
 * @param {{ out: string, production: boolean }} options
 * @returns {import('esbuild').BuildOptions[]}
 */
export function pdfJsBuilds({ out, production }) {
  const shared = {
    bundle: true,
    metafile: true,
    minify: production,
    logLevel: "warning",
    platform: "browser",
    format: "iife",
    target: "chrome120",
    // Node's modules, which PDF.js reaches only under Node.
    external: ["fs", "http", "https", "url", "zlib", "canvas", "module"],
  };
  const build = "pdfjs-dist/legacy/build";
  return [
    {
      ...shared,
      stdin: {
        contents: `export * from "${build}/pdf.min.mjs";`,
        resolveDir: root,
      },
      globalName: "vscodianPdfJs",
      outfile: path.join(out, "pdfjs.js"),
    },
    {
      ...shared,
      entryPoints: [require.resolve(`${build}/pdf.worker.min.mjs`)],
      outfile: path.join(out, "pdfjs-worker.js"),
    },
  ];
}

/** Copy PDF.js's CMaps (without them, some CJK text is not read) into `out`. */
export async function copyCMaps(out) {
  const source = path.dirname(require.resolve("pdfjs-dist/package.json"));
  await cp(path.join(source, "cmaps"), path.join(out, "cmaps"), {
    recursive: true,
  });
}

/** Copy the PDF engine (embedpdf.wasm) into `out`. */
export async function copyEngine(out) {
  await mkdir(out, { recursive: true });
  await copyFile(
    require.resolve("@embedpdf/engine-runtime-wasm32/embedpdf.wasm"),
    path.join(out, "embedpdf.wasm"),
  );
}
