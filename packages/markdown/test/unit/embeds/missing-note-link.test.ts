import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createRenderPass } from "../../../src/plugins/render/pass";
import { EmbedErrors } from "../../../src/plugins/embeds/embed-errors";
import { ImageStandIns } from "../../../src/plugins/embeds/stand-in";
import { MissingSection } from "../../../src/plugins/embeds/note";
import { isBlockControl } from "../../../src/webview/ui/block-pointer";

test("a missing note's name is an unresolved link; other missing embeds are text", (t) => {
  const dom = new JSDOM("<body></body>");
  const globals = {
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLImageElement: dom.window.HTMLImageElement,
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
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const pass = createRenderPass({
    container,
    source: "",
    context: {},
    passes: new Set(),
  });
  const errors = new EmbedErrors(pass, new ImageStandIns(), () => true);
  const shown = (target: string, error: unknown = new Error("gone")) => {
    const embed = dom.window.document.createElement("span");
    embed.dataset.wiki = "true";
    container.append(embed);
    errors.show(embed, target, error);
    const link = embed.querySelector<HTMLElement>("[data-href]");
    return { embed, link, href: link?.dataset.href };
  };
  for (const target of ["o", "folder/笔记", "Gone.md", "Gone#Heading"]) {
    const { embed, link, href } = shown(target);
    assert.equal(href, target);
    assert.equal(embed.textContent, `“${target}” could not be found.`);
    assert.ok(link?.classList.contains("is-unresolved"));
    // Not an <a>, which a plain click would follow.
    assert.equal(link?.tagName, "SPAN");
    // A plain click on it reveals the source, as beside it.
    assert.equal(isBlockControl(container, link), false);
  }
  // Raw HTML's <img> is an image, whatever its path looks like. A Markdown
  // one (`note-image`) may embed a note.
  const image = (classes: string) => {
    const img = dom.window.document.createElement("img");
    img.className = classes;
    container.append(img);
    errors.show(img, "nothing", new Error("gone"));
    return container.lastElementChild!;
  };
  assert.equal(image("").querySelector("[data-href]"), null);
  assert.equal(image("").textContent, "“nothing” could not be found.");
  assert.ok(image("note-image").querySelector("[data-href]"));
  // A Markdown destination is percent-encoded: the name reads decoded, and
  // the link is followed as written. A malformed escape stays as it is.
  for (const [target, name] of [
    ["%E7%BC%BA%20a.md", "缺 a.md"],
    ["100%.md", "100%.md"],
  ] as const) {
    const embed = dom.window.document.createElement("span");
    container.append(embed);
    errors.show(embed, target, new Error("gone"));
    const link = embed.querySelector<HTMLElement>("[data-href]")!;
    assert.equal(link.textContent, name);
    assert.equal(link.dataset.href, target);
  }
  assert.equal(shown("a%20b").link?.textContent, "a%20b");
  assert.equal(shown("gone.png").href, undefined);
  assert.equal(shown("report.pdf#page=2").href, undefined);
  assert.equal(shown("Note#Heading", new MissingSection()).href, undefined);
});
