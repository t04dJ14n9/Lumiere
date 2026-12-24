// Builds the extension into dist/:
//   dist/extension.js   the extension host (src/extension.ts, both products)
//   dist/markdown/      VSCodian's webviews, workers and API types
//   dist/pdf/           VSCodian PDF's viewer, PDF engine and agent bridge
// Each product builds its own assets (its scripts/build.mjs); this script
// bundles the host and copies those assets into place.
//
// Usage: node scripts/build.mjs [--production]
import { execFileSync } from "node:child_process";
import { access, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { lazyBridgeServer } from "../packages/pdf/scripts/lazy-bridge-server.mjs";
import { lazyYaml } from "../packages/markdown/scripts/lazy-yaml.mjs";
import { stripContributions } from "../packages/markdown/scripts/strip-contributions.mjs";
import {
  hostExcludedImportChain,
  hostExcludedPackages,
  keepsBasenameCreate,
} from "./bundle-checks.mjs";

const production = process.argv.includes("--production");
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "dist");
const products = ["markdown", "pdf"];

function buildProduct(name) {
  execFileSync(
    process.execPath,
    ["scripts/build.mjs", ...(production ? ["--production"] : [])],
    { cwd: path.join(root, "packages", name), stdio: "inherit" },
  );
}

await rm(dist, { recursive: true, force: true });
// The translations VS Code loads, built from l10n/<language>/ (scripts/l10n.ts).
execFileSync(process.execPath, ["--import", "tsx", "scripts/l10n.ts"], {
  cwd: root,
  stdio: "inherit",
});
for (const name of products) {
  buildProduct(name);
}
const hostOptions = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["vscode"],
  sourcemap: !production,
  minify: production,
  logLevel: "info",
};
// Host code that is needed now and then: each is a file of its own that the
// host loads on first use, where it imports it dynamically by this name.
const onFirstUse = {
  "change-setting": "packages/pdf/src/extension/plugins/pdfSettings",
  "note-write": "src",
};
for (const [name, folder] of Object.entries(onFirstUse)) {
  await esbuild.build({
    ...hostOptions,
    entryPoints: [path.join(root, folder, `${name}.ts`)],
    outfile: path.join(dist, `${name}.js`),
  });
}
const host = await esbuild.build({
  ...hostOptions,
  entryPoints: [path.join(root, "src/extension.ts")],
  outfile: path.join(dist, "extension.js"),
  metafile: true,
  plugins: [
    {
      name: "on-first-use",
      setup(build) {
        build.onResolve({ filter: /^\.\// }, ({ path: file, kind }) =>
          kind === "dynamic-import" && Object.hasOwn(onFirstUse, file.slice(2))
            ? { path: `${file}.js`, external: true }
            : undefined,
        );
      },
    },
    lazyBridgeServer("./pdf/agent-bridge-server.js"),
    lazyYaml("./markdown/yaml-runtime.cjs"),
    stripContributions,
  ],
});
// The PDF engine ships once, in the PDF viewer's folder: the Markdown editor's
// PDF embeds load that copy (packages/markdown/src/host/editor-panels.ts), so
// the Markdown build's own copy (which its browser tests load) stays out.
const sharedPdfEngine = path.join("markdown", "webview", "embedpdf.wasm");
for (const name of products) {
  const from = path.join(root, "packages", name, "dist");
  await cp(from, path.join(dist, name), {
    recursive: true,
    filter: (source) =>
      path.join(name, path.relative(from, source)) !== sharedPdfEngine,
  });
}
await access(path.join(dist, "pdf", "webview", "embedpdf.wasm"));

// Every bundled source file, for scripts/third-party-notices.mjs.
const productInputs = [];
for (const name of products) {
  const file = path.join(
    root,
    "packages",
    name,
    "artifacts/bundle-inputs.json",
  );
  const inputs = JSON.parse(await readFile(file, "utf8"));
  productInputs.push(
    ...inputs.map((input) => path.join("packages", name, input)),
  );
}
// Fail loudly if Follow Link create-on-click for basename Markdown links
// was dropped (wrong @workshop/markdown resolution / stale foreign worktree).
const extensionJs = await readFile(path.join(dist, "extension.js"), "utf8");
// A development build spaces the property (`create: r.wiki ||`), a production one does not.
if (!keepsBasenameCreate(extensionJs)) {
  throw new Error(
    "dist/extension.js missing Markdown basename create path (expected create:<wiki>||...)",
  );
}
if (production && !/yaml-runtime\.cjs/.test(extensionJs)) {
  throw new Error(
    "dist/extension.js must lazy-require markdown/yaml-runtime.cjs",
  );
}
const hostInputs = Object.keys(host.metafile.inputs);
const linksHost = hostInputs.find((input) =>
  input.replaceAll("\\", "/").endsWith("plugins/links/host.ts"),
);
const expectedLinksHost = path
  .join("packages", "markdown", "src", "plugins", "links", "host.ts")
  .replaceAll("\\", "/");
if (!linksHost || linksHost.replaceAll("\\", "/") !== expectedLinksHost) {
  throw new Error(
    `extension bundle must include ${expectedLinksHost}, got ${linksHost ?? "(missing)"}`,
  );
}
// The host must not bundle editor-only CodeMirror code: it loads at activation
// in every window. (markdown/table-cell.ts once imported the `./dialect`
// barrel, which re-exports `language.ts`, and added 166,264 bytes to the host.)
// Judged by what the output holds, so an import esbuild tree-shakes away passes.
const hostOutput = Object.values(host.metafile.outputs).find(
  (output) => output.entryPoint,
);
const excludedChain = hostExcludedImportChain(
  host.metafile.inputs,
  hostOutput.entryPoint,
  hostOutput.inputs,
);
if (excludedChain) {
  throw new Error(
    `extension bundle must not include ${hostExcludedPackages.join(", ")}, ` +
      `but it reaches ${excludedChain.at(-1)} through:\n  ` +
      `${excludedChain.slice(0, -1).join("\n  -> ")}\n` +
      "Fix the import in that chain that pulls editor-only code into the host: " +
      "import from a module that does not reach CodeMirror (for the Markdown " +
      "dialect, `markdown/dialect/parser`, not the `markdown/dialect` barrel, " +
      "which re-exports `language.ts`), or keep the code in the webview. " +
      "See plugins/dialect/host-definition.ts.",
  );
}

await mkdir(path.join(root, "artifacts"), { recursive: true });
await writeFile(
  path.join(root, "artifacts/bundle-inputs.json"),
  JSON.stringify(
    [
      ...new Set([...Object.keys(host.metafile.inputs), ...productInputs]),
    ].sort(),
    null,
    1,
  ),
);
