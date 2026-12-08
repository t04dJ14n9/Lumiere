import test from "node:test";
import assert from "node:assert/strict";
import { enhanceEmbeds } from "../../../src/plugins/embeds/post-process";
import type {
  RenderPass,
  RenderService,
} from "../../../src/plugins/render/api";
import type { Resource, Resources } from "../../../src/plugins/resources/api";
import { staticInputs } from "../../support/static-inputs";
import { type DomWindow, withDomAsync } from "../../support/jsdom-globals";

const base: Resource = {
  kind: "base",
  source: "file:///vault/Tasks.base",
  url: "https://webview/Tasks.base",
  text: "views:\n  - type: table\n    name: All\n",
  entries: [],
};

/** Waits for the runtime's import, which the embed started first, to land. */
async function runtimeLoaded(): Promise<void> {
  await import("../../../src/plugins/embeds/base-embed");
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function show(window: DomWindow, resource: Resource) {
  const container = window.document.querySelector<HTMLElement>("main")!;
  const embeds = enhanceEmbeds({
    pass: { container, ancestry: [], measure() {} } as unknown as RenderPass,
    resources: { peek: () => resource } as unknown as Resources,
    render: {} as RenderService,
    open() {},
  });
  return { container, embeds };
}

test("a note's embeds download no Bases runtime until a base is shown", async () => {
  const inputs = await staticInputs("src/plugins/embeds/post-process.ts");
  assert.ok(inputs.some((file) => file.endsWith("embeds/post-process.ts")));
  assert.deepEqual(
    inputs.filter((file) => file.includes("markdown/bases/")),
    [],
  );
});

test("a base embed is drawn once the Bases runtime has loaded", async () => {
  await withDomAsync(
    '<main><span data-resource="Tasks.base"></span></main>',
    async (window) => {
      const { container, embeds } = show(window, base);
      const embed = container.querySelector("span")!;
      await runtimeLoaded();
      assert.ok(embed.classList.contains("bases-embed"));
      assert.ok(embed.querySelector(".bases-view"));
      embeds.dispose();
    },
  );
});

test("a base embed released while the runtime loads draws nothing", async () => {
  await withDomAsync(
    '<main><span data-resource="Tasks.base"></span></main>',
    async (window) => {
      const { container, embeds } = show(window, base);
      embeds.dispose();
      await runtimeLoaded();
      assert.equal(container.querySelector(".bases-embed"), null);
    },
  );
});
