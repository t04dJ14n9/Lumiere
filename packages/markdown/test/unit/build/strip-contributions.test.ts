import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { transformSync } from "esbuild";
import { allManifests } from "../../../src/plugins/catalog";
import type { Manifest } from "../../../src/shared/manifest";

/** The build scripts are plain ESM without declarations. */
async function strip(): Promise<(source: string) => string> {
  const script = new URL(
    "../../../scripts/strip-contributions.mjs",
    import.meta.url,
  );
  return (await import(script.href)).withoutContributions;
}

test("a bundled manifest has its commands but no menus, keybindings or views", async () => {
  const withoutContributions = await strip();
  const source = `import { a } from "./a";
export default defineManifest({
  id: "x",
  contributes: {
    commands: [{ id: "one", title: "One" }],
    menus: [
      ...a.map((command) => ({ command })),
    ],
    views: [],
  },
  config: { views: 1 },
});
`;
  const stripped = withoutContributions(source);
  assert.equal(stripped.split("\n").length, source.split("\n").length);
  assert.match(stripped, /commands: \[\{ id: "one"/);
  assert.match(stripped, /config: \{ views: 1 \}/);
  assert.doesNotMatch(stripped, /menus|views: \[/);
  transformSync(stripped, { loader: "ts" });
});

test("every plugin's manifest still parses without them", async () => {
  const withoutContributions = await strip();
  const directory = new URL("../../../src/plugins/", import.meta.url);
  const contributed = (manifest: Manifest) =>
    ["menus", "keybindings", "views"].some(
      (kind) => kind in (manifest.contributes ?? {}),
    );
  let stripped = 0;
  for (const name of readdirSync(directory)) {
    let source: string;
    try {
      source = readFileSync(new URL(`${name}/manifest.ts`, directory), "utf8");
    } catch {
      continue;
    }
    const text = withoutContributions(source);
    transformSync(text, { loader: "ts" });
    stripped += text === source ? 0 : 1;
  }
  assert.equal(stripped, allManifests().filter(contributed).length);
});
