import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { createRenderPass } from "../../../src/plugins/render/pass";
import type { RenderService } from "../../../src/plugins/render/api";
import type { Resources } from "../../../src/plugins/resources/api";
import { enhanceEmbeds } from "../../../src/plugins/embeds/post-process";

test("a whole-note embed is titled with the note's base name, a part of one is not", async (t) => {
  const dom = new JSDOM("<body></body>");
  const globals = {
    document: dom.window.document,
    HTMLImageElement: dom.window.HTMLImageElement,
    AbortController: dom.window.AbortController,
  };
  for (const [name, value] of Object.entries(globals)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (saved) {
        Object.defineProperty(globalThis, name, saved);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    });
  }
  const resources: Resources = {
    load: async () => ({
      kind: "note",
      source: "file:///vault/folder/My%20%E7%AC%94%E8%AE%B0.md",
      url: "file:///vault/folder/note.md",
      text: "# Heading\r\n\r\ntext ^id",
    }),
  };
  const render: RenderService = {
    trusted: true,
    async into(container, source, context = {}) {
      return createRenderPass({
        container,
        source,
        context,
        passes: new Set(),
      });
    },
  };
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const targets = ["folder/note", "note#Heading", "note#^id"];
  container.innerHTML = targets
    .map((to) => `<span data-wiki="true" data-resource="${to}"></span>`)
    .join("");
  const pass = createRenderPass({
    container,
    source: "",
    context: {},
    passes: new Set(),
  });
  const embeds = enhanceEmbeds({ pass, render, resources, open() {} });
  for (let turn = 0; turn < 5; turn++) {
    await setImmediate();
  }
  const titles = [...container.children].map(
    (embed) => embed.querySelector(".note-embed-title")?.textContent,
  );
  assert.deepEqual(titles, ["My 笔记", undefined, undefined]);
  // Not a heading: nothing that collects headings finds it.
  assert.equal(container.querySelector("h1, h2, h3, h4, h5, h6"), null);
  embeds.dispose();
});
