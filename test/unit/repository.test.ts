import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

test("generated VS Code test cache is ignored and never tracked", () => {
  assert.equal(
    execFileSync("git", ["ls-files", "--", ".vscode-test"], {
      encoding: "utf8",
    }),
    "",
  );
  const ignored = readFileSync(".gitignore", "utf8").split("\n");
  assert.ok(
    ignored.includes(".vscode-test") || ignored.includes(".vscode-test/"),
  );
});

test("no two tracked paths differ only by letter case", () => {
  // macOS and Windows file systems cannot check out both.
  const paths = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  const seen = new Map<string, string>();
  const collisions: string[] = [];
  for (const path of paths) {
    const key = path.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined && other !== path) {
      collisions.push(`${other} and ${path}`);
    }
    seen.set(key, path);
  }
  assert.deepEqual(collisions, []);
});

test("Lumiere opens PDF links with Lumiere PDF's Open Location command", async () => {
  const { OPEN_LOCATION_COMMAND_ID } =
    await import("../../packages/pdf/src/shared/command-ids");
  const navigation = readFileSync(
    "packages/markdown/src/host/navigation.ts",
    "utf8",
  );
  assert.match(
    navigation,
    new RegExp(`PDF_OPEN_LOCATION_COMMAND = "${OPEN_LOCATION_COMMAND_ID}"`),
  );
});

test("the Settings editor is opened only through each product's settings-editor helper", () => {
  // Run directly, these commands send the whole Settings editor back to the
  // extension as JSON, which froze Cursor's window (settings-editor.ts).
  const helpers = new Set([
    "packages/markdown/src/host/settings-editor.ts",
    "packages/pdf/src/extension/settings-editor.ts",
  ]);
  const sources = execFileSync(
    "git",
    ["ls-files", "-z", "--", "packages/*/src/**.ts", "src/**.ts"],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((path) => path && !path.endsWith(".test.ts"));
  const direct = sources.filter(
    (path) =>
      !helpers.has(path) &&
      /workbench\.action\.(openSettings|openGlobalSettings|openWorkspaceSettings|openFolderSettings)\b/u.test(
        readFileSync(path, "utf8"),
      ),
  );
  assert.deepEqual(direct, []);
});

test("no extension source finds files next to itself, since the bundle moves it", () => {
  // Everything runs from dist/extension.js, but each product's assets are in
  // dist/markdown or dist/pdf; a __dirname path broke the vault worker once.
  const sources = execFileSync(
    "git",
    ["ls-files", "-z", "--", "packages/*/src/**.ts", "src/**.ts"],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((path) => path && !path.endsWith(".test.ts"));
  const relative = sources.filter((path) =>
    /\b__(?:dirname|filename)\b/u.test(readFileSync(path, "utf8")),
  );
  assert.deepEqual(relative, []);
});

test("the lockfile holds one version of each CodeMirror and Lezer package", () => {
  // Their parsers, states and trees check each other with instanceof and
  // shared tables, and a second copy is bundled, shipped and loaded again.
  const lockfile = readFileSync("pnpm-lock.yaml", "utf8");
  // The `packages:` section lists each resolved version once; `snapshots:`
  // repeats them with their dependencies.
  const resolved = lockfile.slice(
    lockfile.indexOf("\npackages:\n"),
    lockfile.indexOf("\nsnapshots:\n"),
  );
  const versions = new Map<string, string[]>();
  for (const match of resolved.matchAll(
    /^ {2}'?(@(?:codemirror|lezer)\/[^@'\s]+)@([^':\s]+)'?:/gmu,
  )) {
    const name = match[1]!;
    versions.set(name, [...(versions.get(name) ?? []), match[2]!]);
  }
  assert.ok(versions.size > 10, "the lockfile's packages were found");
  const duplicated = [...versions]
    .filter(([, found]) => found.length > 1)
    .map(([name, found]) => `${name}: ${found.join(", ")}`);
  assert.deepEqual(duplicated, []);
});

test("every Playwright config fails the run on a committed test.only in CI", async () => {
  // A stray `test.only` otherwise passes CI green while skipping the rest of
  // its file. The restricted-mode config inherits it from the VS Code one.
  const configs = execFileSync(
    "git",
    ["ls-files", "-z", "--", "**playwright.config.ts"],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  assert.ok(configs.length >= 7, "the Playwright configs were found");
  for (const file of configs) {
    const { default: config } = (await import(
      pathToFileURL(resolve(file)).href
    )) as { default: { forbidOnly?: boolean } };
    assert.strictEqual(config.forbidOnly, Boolean(process.env.CI), file);
  }
});

test("every real-VS Code Playwright config runs in test:vscode, CI and the release", () => {
  // packages/pdf/test/vscode/restricted was in none of the three: the base
  // config ignores that folder, so nothing ran it.
  const configs = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--",
      "test/vscode/playwright.config.ts",
      "packages/pdf/test/vscode/**playwright.config.ts",
    ],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  assert.ok(configs.length >= 3, "the real-VS Code configs were found");
  const scripts = (
    JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
    }
  ).scripts;
  const workflows = ["ci.yml", "release.yml"].map((name) =>
    readFileSync(`.github/workflows/${name}`, "utf8"),
  );
  for (const file of configs) {
    assert.ok(
      scripts["test:vscode"]!.includes(`-c ${file}`),
      `test:vscode: ${file}`,
    );
    for (const workflow of workflows) {
      assert.ok(workflow.includes(file), `a workflow runs ${file}`);
    }
  }
  assert.ok(
    scripts["test:vscode:restricted"]!.includes(
      "-c packages/pdf/test/vscode/restricted/playwright.config.ts",
    ),
  );
});

test("the Markdown parity notes name the Mermaid version Lumiere ships", () => {
  const shipped = (
    JSON.parse(readFileSync("packages/markdown/package.json", "utf8")) as {
      dependencies: Record<string, string>;
    }
  ).dependencies.mermaid;
  const parity = readFileSync("packages/markdown/docs/PARITY.md", "utf8");
  const named = [
    ...parity.matchAll(/Lumiere still renders with Mermaid (\d+\.\d+\.\d+)/gu),
  ].map((match) => match[1]);
  assert.ok(
    named.length > 0,
    "PARITY.md says which Mermaid Lumiere renders with",
  );
  assert.deepEqual(new Set(named), new Set([shipped]));
});

test("the Markdown capability table describes only the VS Code extension", () => {
  // The hosts outside VS Code (the app, DSH) live on a frozen branch
  // (AGENTS.md); main has no such behaviour to describe.
  const capabilities = readFileSync(
    "packages/markdown/CAPABILITIES.md",
    "utf8",
  );
  assert.doesNotMatch(capabilities, /\bDSH\b/u);
});

test("the plans do not say CI skips the real-VS Code specs, which it runs", () => {
  assert.match(
    readFileSync(".github/workflows/ci.yml", "utf8"),
    /name: vscode \(\$\{\{ matrix\.suite \}\}\)/u,
  );
  for (const file of [
    "packages/markdown/IMPLEMENTATION_PLAN.md",
    "packages/pdf/README.md",
  ]) {
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /GitHub Actions does not run/u,
      file,
    );
  }
});
