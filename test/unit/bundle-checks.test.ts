import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bundleGrowth,
  excludedImportChain,
  gatedBundleRows,
  sidePageExcludedPackages,
  hostExcludedImportChain,
  keepsBasenameCreate,
} from "../../scripts/bundle-checks.mjs";

test("the basename create path is found in the readable build and the minified one", () => {
  // `pnpm build`, as `pnpm test:vscode` builds it.
  assert.ok(
    keepsBasenameCreate(
      "      create: request2.wiki || mayCreateNote(path13),",
    ),
  );
  // `pnpm package`.
  assert.ok(keepsBasenameCreate("{create:e.wiki||Wt(n)}"));
  assert.ok(keepsBasenameCreate("{create:$e.wiki||Wt(n)}"));
});

test("a build without it is caught", () => {
  assert.equal(keepsBasenameCreate("create: true, wiki: false"), false);
  assert.equal(keepsBasenameCreate(""), false);
});

test("growth of the entry or the extension host fails; of other rows it warns", () => {
  const grown = bundleGrowth(
    {
      "webview entry (editor.js)": 1101,
      "extension host": 1200,
      "webview lazy chunks (count)": 50,
      "webview lazy chunks (total)": 2000,
      "pdf viewer (JS, CSS, WASM)": 5000,
    },
    {
      "webview entry (editor.js)": 1000,
      "extension host": 1000,
      "webview lazy chunks (count)": 10,
      "webview lazy chunks (total)": 1000,
    },
    0.1,
  );
  assert.deepEqual(grown.failures, [
    { name: "webview entry (editor.js)", before: 1000, now: 1101 },
    { name: "extension host", before: 1000, now: 1200 },
  ]);
  // Counts, and rows with no baseline, are never judged.
  assert.deepEqual(
    grown.warnings.map((row) => row.name),
    ["webview lazy chunks (total)"],
  );
});

test("growth within the tolerance, and shrinking, pass", () => {
  const grown = bundleGrowth(
    { "webview entry (editor.js)": 1100, "extension host": 500 },
    { "webview entry (editor.js)": 1000, "extension host": 1000 },
    0.1,
  );
  assert.deepEqual(grown, { failures: [], warnings: [] });
});

test("the baseline has every gated row and the PDF rows the report measures", () => {
  const report = readFileSync("scripts/bundle-size.mjs", "utf8");
  const baseline = JSON.parse(
    readFileSync("scripts/bundle-baseline.json", "utf8"),
  ) as Record<string, number>;
  const rows = [
    ...gatedBundleRows,
    "pdf viewer (JS, CSS, WASM)",
    "pdf agent bridge",
  ];
  for (const name of rows) {
    assert.ok(report.includes(JSON.stringify(name)), name);
    assert.equal(typeof baseline[name], "number", name);
  }
});

const pnpm = (name: string) =>
  `node_modules/.pnpm/${name.replace("/", "+")}@1.0.0/node_modules/${name}/dist/index.js`;

function inputs(graph: Record<string, string[]>) {
  return Object.fromEntries(
    Object.entries(graph).map(([file, imported]) => [
      file,
      { imports: imported.map((path) => ({ path })) },
    ]),
  );
}

// What the output holds: every file of the graph, unless named in `shakenOut`.
function bundled(graph: Record<string, unknown>, shakenOut: string[] = []) {
  return Object.fromEntries(
    Object.keys(graph).map((file) => [
      file,
      { bytesInOutput: shakenOut.includes(file) ? 0 : 10 },
    ]),
  );
}

test("the host bundle's way to an editor-only CodeMirror package is reported as a chain", () => {
  const graph = inputs({
    "src/extension.ts": ["a.ts", "b.ts"],
    "a.ts": [pnpm("@codemirror/state")],
    "b.ts": ["barrel.ts"],
    "barrel.ts": ["parser.ts", "language.ts"],
    "parser.ts": [],
    "language.ts": [pnpm("@codemirror/language")],
    [pnpm("@codemirror/state")]: [],
    [pnpm("@codemirror/language")]: [],
  });
  assert.deepEqual(
    hostExcludedImportChain(graph, "src/extension.ts", bundled(graph)),
    [
      "src/extension.ts",
      "b.ts",
      "barrel.ts",
      "language.ts",
      pnpm("@codemirror/language"),
    ],
  );
  for (const name of ["@codemirror/view", "@codemirror/lang-markdown"]) {
    const small = inputs({
      "src/extension.ts": [pnpm(name)],
      [pnpm(name)]: [],
    });
    const chain = hostExcludedImportChain(
      small,
      "src/extension.ts",
      bundled(small),
    );
    assert.equal(chain?.at(-1), pnpm(name));
  }
});

test("the host's own CodeMirror packages, and cycles, pass", () => {
  const graph = inputs({
    "src/extension.ts": ["a.ts", pnpm("@codemirror/state")],
    "a.ts": [
      "src/extension.ts",
      pnpm("@codemirror/collab"),
      pnpm("@codemirror/language-data"),
    ],
    [pnpm("@codemirror/state")]: [],
    [pnpm("@codemirror/collab")]: [],
    [pnpm("@codemirror/language-data")]: [],
  });
  assert.equal(
    hostExcludedImportChain(graph, "src/extension.ts", bundled(graph)),
    null,
  );
});

test("an editor-only package that is imported but tree-shaken out of the output passes", () => {
  // `export { EditorView } from "@codemirror/view"` that nothing uses: the
  // graph reaches the package, the output holds no code from it.
  const graph = inputs({
    "src/extension.ts": ["table-cell.ts"],
    "table-cell.ts": [pnpm("@codemirror/view")],
    [pnpm("@codemirror/view")]: [],
  });
  const shaken = bundled(graph, ["table-cell.ts", pnpm("@codemirror/view")]);
  assert.equal(
    hostExcludedImportChain(graph, "src/extension.ts", shaken),
    null,
  );
  // The same package with code in the output is an offence.
  assert.deepEqual(
    hostExcludedImportChain(graph, "src/extension.ts", bundled(graph)),
    ["src/extension.ts", "table-cell.ts", pnpm("@codemirror/view")],
  );
});

test("the File Properties page's check names any CodeMirror package by its scope", () => {
  const inputs = {
    "src/main.ts": { imports: [{ path: "src/lists.ts" }] },
    "src/lists.ts": {
      imports: [{ path: "node_modules/@codemirror/view/dist/index.js" }],
    },
    "node_modules/@codemirror/view/dist/index.js": { imports: [] },
  };
  assert.deepEqual(
    excludedImportChain({
      inputs,
      entry: "src/main.ts",
      bundled: {
        "src/main.ts": { bytesInOutput: 10 },
        "node_modules/@codemirror/view/dist/index.js": { bytesInOutput: 10 },
      },
      packages: sidePageExcludedPackages,
    }),
    [
      "src/main.ts",
      "src/lists.ts",
      "node_modules/@codemirror/view/dist/index.js",
    ],
  );
  assert.equal(
    excludedImportChain({
      inputs,
      entry: "src/main.ts",
      bundled: { "src/main.ts": { bytesInOutput: 10 } },
      packages: sidePageExcludedPackages,
    }),
    null,
  );
});
