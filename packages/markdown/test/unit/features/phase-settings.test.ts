import test from "node:test";
import assert from "node:assert/strict";
import { createRoot, type Plugin } from "@workshop/core";
import {
  featureController,
  phaseSettings,
} from "../../../src/webview/features";

// A note without frontmatter has no hints for the Properties sheet's chunks,
// so its first view must turn Smart Lists on without waiting for them.
test(
  "a note without frontmatter gets its first view's features before the Properties sheet loads",
  { timeout: 5000 },
  async () => {
    const root = createRoot({
      logger: { debug() {}, warn() {}, error() {} },
    });
    const started: string[] = [];
    let loadProperties!: () => void;
    const propertiesLoaded = new Promise<void>((resolve) => {
      loadProperties = resolve;
    });
    const configure = featureController(root, async (id) => {
      if (id === "properties") {
        await propertiesLoaded;
      }
      return {
        name: id,
        apply() {
          started.push(id);
        },
      } satisfies Plugin<unknown>;
    });
    const settings = {
      properties: { enabled: true, config: {} },
      smartLists: { enabled: true, config: {} },
    };

    await configure(phaseSettings(settings, "paint", false), false, "paint");
    assert.deepEqual(started, ["smartLists"]);

    const all = configure(phaseSettings(settings, "all", false), false, "all");
    loadProperties();
    await all;
    assert.deepEqual(started.sort(), ["properties", "smartLists"]);
    await root.dispose();
  },
);

test("a note with frontmatter keeps the Properties sheet in every phase", () => {
  const settings = { properties: { enabled: true, config: { a: 1 } } };
  assert.equal(phaseSettings(settings, "chrome", true), settings);
  assert.equal(phaseSettings(settings, "all", false), settings);
  assert.deepEqual(phaseSettings(settings, "paint", false).properties, {
    enabled: false,
    config: { a: 1 },
  });
});
