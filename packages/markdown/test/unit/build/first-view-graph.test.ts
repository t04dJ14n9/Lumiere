import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

type Chunks = Record<string, string[]>;
interface Merge {
  metafile: esbuild.Metafile;
  workingDirectory: string;
  directory: string;
  build: esbuild.BuildOptions;
}

/** The build scripts are plain ESM without declarations. */
async function scripts() {
  const directory = new URL("../../../scripts/", import.meta.url);
  const load = (name: string) => import(new URL(name, directory).href);
  return {
    featureChunks: (await load("feature-chunks.mjs"))
      .featureChunks as (options: {
      metafile: esbuild.Metafile;
      workingDirectory: string;
      distDirectory: string;
    }) => Chunks,
    mergeEntryGraph: (await load("merge-entry-graph.mjs")).mergeEntryGraph as (
      options: Merge,
    ) => Promise<number>,
    mergeFirstView: (await load("merge-first-view.mjs")).mergeFirstView as (
      options: Merge & { files: string[] },
    ) => Promise<string[]>,
    foldedFeatureChunks: (await load("merge-first-view.mjs"))
      .foldedFeatureChunks as (
      chunks: Chunks,
      folded: string[],
      file: string,
    ) => Chunks,
  };
}

/**
 * An entry, three features of the first view (a, b, c) and two that come
 * later (d, e), with modules shared by several of them: esbuild splits those
 * into chunks the way it does for the editor. `seen` records each module's
 * evaluation, so one that existed twice would show.
 */
async function build(minify = true) {
  const root = await mkdtemp(path.join(tmpdir(), "first-view-graph-"));
  const feature = (id: string, uses: string[], effects: string[] = []) =>
    [
      ...effects.map((effect) => `import "../../shared/${effect}";`),
      ...uses.map((use) => `import * as ${use} from "../../shared/${use}";`),
      `export const name = [${uses.map((use) => `${use}.id`).join(", ")}].join("+") + "@${id}";`,
    ].join("\n") + "\n";
  const files: Record<string, string> = {
    "src/shared/tally.ts":
      "const seen: string[] = [];\n(globalThis as { seen?: string[] }).seen = seen;\nexport const tally = (id: string) => void seen.push(id);\n",
    // The chunk for a and b imports the one for a, b and c.
    "src/shared/ab.ts":
      'import { tally } from "./tally";\nimport { id as abc } from "./abc";\ntally("ab");\nexport const id = `ab${abc}`;\n',
    "src/shared/abc.ts":
      'import { tally } from "./tally";\ntally("abc");\nexport const id = "abc";\n',
    "src/shared/ac.ts": 'export const id = "ac";\n',
    // Shared by the first view's a and the later d.
    "src/shared/ad.ts": 'export const id = "ad";\n',
    // Shared by the later d and e only.
    "src/shared/de.ts": 'export const id = ["d", "e"].join("");\n',
    // A chunk with no export, shared by a first-view feature and a later one.
    "src/shared/ae-effect.ts":
      'import { tally } from "./tally";\ntally("ae-effect");\nexport {};\n',
    "src/plugins/a/webview.ts": feature("a", ["ab", "ac", "ad"], ["ae-effect"]),
    "src/plugins/b/webview.ts": feature("b", ["ab"]),
    "src/plugins/c/webview.ts": feature("c", ["ac", "abc"]),
    "src/plugins/d/webview.ts": feature("d", ["ad", "de"]),
    "src/plugins/e/webview.ts": feature("e", ["de"], ["ae-effect"]),
    "src/webview/main.ts": [
      'import { tally } from "../shared/tally";',
      'tally("main");',
      "(globalThis as { done?: Promise<string[]> }).done = (async () => {",
      "  const trace: string[] = [];",
      ...["a", "b", "c", "d", "e"].map(
        (id) =>
          `  trace.push((await import("../plugins/${id}/webview")).name);`,
      ),
      "  return trace;",
      "})();",
    ].join("\n"),
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  const directory = path.join(root, "dist", "webview");
  const options = {
    absWorkingDir: root,
    entryPoints: { editor: "src/webview/main.ts" },
    outdir: directory,
    bundle: true,
    minify,
    sourcemap: !minify,
    splitting: true,
    format: "esm",
    target: "chrome120",
    metafile: true,
    logLevel: "silent",
  } as const;
  const { metafile } = await esbuild.build(options);
  const { featureChunks, mergeEntryGraph } = await scripts();
  const merge: Merge = {
    metafile,
    workingDirectory: root,
    directory,
    build: { minify, sourcemap: !minify, target: "chrome120" },
  };
  const chunks = featureChunks({
    metafile,
    workingDirectory: root,
    distDirectory: path.join(root, "dist"),
  });
  await mergeEntryGraph(merge);
  return { merge, chunks, directory };
}

/** The first view's files, as the host lists them: those of a, b and c. */
const firstView = (chunks: Chunks) => [
  ...new Set(["a", "b", "c"].flatMap((id) => chunks[id]!)),
];
const chunkFiles = async (directory: string) =>
  (await readdir(directory)).filter((file) => /^chunk-.*\.js$/.test(file));

for (const minify of [true, false]) {
  test(`the ${minify ? "production" : "development"} first view folds shared chunks and preserves module identity`, async () => {
    const { merge, chunks, directory } = await build(minify);
    const { mergeFirstView } = await scripts();
    const shared = firstView(chunks).filter((file) =>
      file.startsWith("webview/chunk-"),
    );
    assert.ok(shared.length >= 3, `${shared.length} shared chunks to fold`);
    const before = await chunkFiles(directory);

    const folded = await mergeFirstView({ ...merge, files: firstView(chunks) });

    assert.deepEqual([...folded].sort(), [...shared].sort());
    const left = await chunkFiles(directory);
    // The chunk only the later features share is not the first view's.
    assert.equal(left.length, 1);
    assert.equal(before.length - shared.length, 1);
    const text = await readFile(path.join(directory, "first-view.js"), "utf8");
    assert.deepEqual(
      [
        ...new Set(
          [...text.matchAll(/from\s*"\.\/([^"]+)"/g)].map((m) => m[1]),
        ),
      ],
      ["editor.js"],
      "first-view.js imports nothing but the entry",
    );

    if (!minify) {
      const map = JSON.parse(
        await readFile(path.join(directory, "first-view.js.map"), "utf8"),
      );
      assert.ok(
        map.sources.some((file: string) => file.endsWith("src/shared/abc.ts")),
      );
    }
    await import(pathToFileURL(path.join(directory, "editor.js")).href);
    const trace = await (globalThis as unknown as { done: Promise<string[]> })
      .done;
    assert.deepEqual(trace, [
      "ababc+ac+ad@a",
      "ababc@b",
      "ac+abc@c",
      "ad+de@d",
      "de@e",
    ]);
    // Each module ran once, the one with no export too, a module before its user.
    const seen = (globalThis as unknown as { seen: string[] }).seen;
    assert.deepEqual([...seen].sort(), ["ab", "abc", "ae-effect", "main"]);
    assert.ok(seen.indexOf("abc") < seen.indexOf("ab"));
  });
}

test("the lists name first-view.js in place of the files it replaced", async () => {
  const { foldedFeatureChunks } = await scripts();
  assert.deepEqual(
    foldedFeatureChunks(
      {
        a: ["webview/webview-A.js", "webview/chunk-1.js", "webview/chunk-2.js"],
        b: ["webview/webview-B.js", "webview/chunk-2.js", "webview/chunk-3.js"],
        c: ["webview/webview-C.js"],
      },
      ["webview/chunk-1.js", "webview/chunk-2.js"],
      "webview/first-view.js",
    ),
    {
      a: ["webview/webview-A.js", "webview/first-view.js"],
      b: [
        "webview/webview-B.js",
        "webview/first-view.js",
        "webview/chunk-3.js",
      ],
      c: ["webview/webview-C.js"],
    },
  );
});

test("a chunk that imports one the first view does not list is refused", async () => {
  const { merge, chunks, directory } = await build();
  const { mergeFirstView } = await scripts();
  const shared = firstView(chunks).filter((file) =>
    file.startsWith("webview/chunk-"),
  );
  // Only the chunk with ab.ts imports another chunk (the one with abc.ts).
  const texts = await Promise.all(
    shared.map((file) => readFile(path.join(directory, "..", file), "utf8")),
  );
  const importer = shared.filter((_file, index) =>
    texts[index]!.includes('"./chunk-'),
  );
  assert.equal(importer.length, 1);
  const imported = path.basename(
    /"\.\/(chunk-[\w-]+\.js)"/.exec(texts[shared.indexOf(importer[0]!)]!)![1]!,
  );
  const other = shared.find(
    (file) => file !== importer[0] && path.basename(file) !== imported,
  );
  assert.ok(other);
  // The imported chunk is left out of the list, so folding would make a cycle.
  await assert.rejects(
    mergeFirstView({ ...merge, files: [importer[0]!, other] }),
    /would import chunk-/,
  );
});

test("a build with fewer than two shared chunks to fold is left alone", async () => {
  const { merge, directory } = await build();
  const { mergeFirstView } = await scripts();
  const before = await chunkFiles(directory);
  assert.deepEqual(
    await mergeFirstView({ ...merge, files: ["webview/webview-A.js"] }),
    [],
  );
  assert.deepEqual(await chunkFiles(directory), before);
});

test("the plain-note build rejects shipped YAML and markdown-it, and autocomplete in the entry", async () => {
  const url = new URL(
    "../../../scripts/first-view-inputs.mjs",
    import.meta.url,
  );
  const { checkFirstViewInputs } = await import(url.href);
  const bytes = (name: string, bytesInOutput: number) => ({
    inputs: { [`../../node_modules/${name}/dist/index.js`]: { bytesInOutput } },
  });
  const check = (name: string, entry: boolean, size = 10) =>
    checkFirstViewInputs(
      { outputs: { "chunk.js": bytes(name, size) } },
      new Set(entry ? ["chunk.js"] : []),
      ["chunk.js"],
    );
  for (const name of ["yaml", "markdown-it"]) {
    assert.throws(() => check(name, false), /first view includes/);
    assert.throws(() => check(name, true), /first view includes/);
    check(name, false, 0);
  }
  assert.throws(
    () => check("@codemirror/autocomplete", true),
    /first view includes/,
  );
  check("@codemirror/autocomplete", false);
  check("@lezer/yaml", true);
});
