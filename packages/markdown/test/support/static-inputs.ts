import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

/** The build scripts are plain ESM without declarations. */
async function staticGraph(): Promise<
  (metafile: esbuild.Metafile, key: string) => Set<string>
> {
  const url = new URL("../../scripts/static-graph.mjs", import.meta.url);
  return (await import(url.href)).staticGraph;
}

/**
 * The source files of `entry` (a path from the package root) that the page
 * downloads with it: what the entry bundles and the shared chunks it imports
 * with a static `import`, built as the webview is (split, so a dynamic
 * `import()` starts a graph of its own and holds back what only it uses).
 * Packages are named from `node_modules/` on.
 */
export async function staticInputs(entry: string): Promise<string[]> {
  const result = await esbuild.build({
    absWorkingDir: fileURLToPath(new URL("../..", import.meta.url)),
    entryPoints: [entry],
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "browser",
    target: "chrome120",
    outdir: "out",
    write: false,
    metafile: true,
    logLevel: "silent",
  });
  const { outputs } = result.metafile;
  const main = Object.keys(outputs).find(
    (key) => outputs[key]!.entryPoint === entry,
  )!;
  const loaded = (await staticGraph())(result.metafile, main);
  return [...loaded].flatMap((key) =>
    Object.entries(outputs[key]!.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([file]) => file.replace(/^.*node_modules\//, "node_modules/")),
  );
}
