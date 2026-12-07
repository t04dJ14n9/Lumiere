import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { createRenderPass } from "../../../src/plugins/render/pass";
import type {
  RenderPass,
  RenderService,
} from "../../../src/plugins/render/api";
import type { Resource, Resources } from "../../../src/plugins/resources/api";
import {
  enhanceEmbeds,
  type PassEmbeds,
} from "../../../src/plugins/embeds/post-process";
import { MAX_EMBEDS } from "../../../src/plugins/embeds/budget";

/**
 * Notes n0 ... n12: each embeds the next one `fan` times, a tree of `fan`^13
 * embeds if nothing stopped it. A note's text is its embeds, one per line.
 */
function vault(fan: number): Resources {
  const note = (level: number): Resource => ({
    kind: "note",
    source: `file:///vault/n${level}.md`,
    url: `file:///vault/n${level}.md`,
    text: Array.from({ length: fan }, () => `![[n${level + 1}]]`).join("\n"),
  });
  return {
    load: async (target) => note(Number(/^n(\d+)/.exec(target)?.[1])),
  };
}

/** Draws a note as its embed placeholders, then embeds them as the plugin does. */
function renderer(resources: Resources) {
  const passes = new Set<RenderPass>();
  const embeds = new Map<RenderPass, PassEmbeds>();
  const render: RenderService = {
    trusted: true,
    async into(container, source, context = {}) {
      const pass = createRenderPass({ container, source, context, passes });
      container.innerHTML = source
        .split("\n")
        .filter(Boolean)
        .map(
          (line) =>
            `<span data-wiki="true" data-resource="${line.slice(3, -2)}"></span>`,
        )
        .join("");
      const own = enhanceEmbeds({ pass, render, resources, open() {} });
      embeds.set(pass, own);
      pass.onDispose(() => own.dispose());
      return pass;
    },
  };
  return { render, embeds };
}

/** Wait until no embed has anything left to load. */
async function settle(root: Element): Promise<void> {
  let previous = -1;
  for (let quiet = 0; quiet < 3;) {
    await setImmediate();
    const count = root.querySelectorAll("*").length;
    quiet = count === previous ? quiet + 1 : 0;
    previous = count;
  }
}

function renderRoot(t: TestContext): HTMLElement {
  const dom = new JSDOM("<body></body>");
  const globals = {
    document: dom.window.document,
    HTMLImageElement: dom.window.HTMLImageElement,
    // The page's own, which its elements accept as an event listener's signal.
    AbortController: dom.window.AbortController,
  };
  const saved = Object.keys(globals).map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  t.after(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) {
        Object.defineProperty(globalThis, name, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
  });
  const root = dom.window.document.createElement("div");
  dom.window.document.body.append(root);
  return root;
}

test("a flat gallery renders all 257 images", async (t) => {
  const root = renderRoot(t);
  const { render } = renderer({
    load: async (target) => ({ kind: "image", source: target, url: target }),
  });
  const gallery = await render.into(
    root,
    Array(MAX_EMBEDS + 1)
      .fill("![[photo.png]]")
      .join("\n"),
  );
  await settle(root);
  assert.equal(root.querySelectorAll("img").length, MAX_EMBEDS + 1);
  await gallery.dispose();
});

test("a note that embeds two notes, each embedding two more, shows no more than the render's budget", async (t) => {
  const root = renderRoot(t);
  const { render } = renderer(vault(2));
  const pass = await render.into(root, "![[n0]]\n![[n0]]");
  await settle(root);
  const sections = root.querySelectorAll(".note-embed").length;
  const refused = [...root.querySelectorAll(".unresolved-embed")].filter(
    (node) => /too many embeds/.test(node.textContent ?? ""),
  );
  assert.equal(sections, MAX_EMBEDS);
  assert.ok(refused.length > 0);
  // The refused ones say why, and name the note.
  assert.match(
    refused[0]!.textContent ?? "",
    /^“n\d+” is not shown: this note already shows too many embeds\.$/,
  );
  await pass.dispose();
  // Reusing the root ancestry after disposal can admit a fresh tree.
  const next = await render.into(root, "![[n0]]", { ancestry: pass.ancestry });
  await settle(root);
  assert.equal(root.querySelectorAll(".note-embed").length, MAX_EMBEDS);
  await next.dispose();
});
