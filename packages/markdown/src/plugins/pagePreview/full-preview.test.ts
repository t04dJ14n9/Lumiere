import { test } from "node:test";
import assert from "node:assert/strict";
import type { RenderPass, RenderService } from "../render/api";
import { renderPreview } from "./content";

class Card {
  children: Card[] = [];
  parentElement = { scrollTop: 516 };
  textContent = "";
  append(node: Card) {
    this.children.push(node);
  }
  replaceChildren(node: Card) {
    this.children = [node];
  }
}

/** A long section's first paint, the scroll threshold and the late full paint. */
test("the same scroll card reaches text beyond a fence and disposes both render passes", async (t) => {
  let nearEnd: () => void = () => {
    throw new Error("no continuation");
  };
  let disconnects = 0;
  class Observer {
    constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
      nearEnd = () => {
        notify([{ isIntersecting: true }]);
      };
    }
    observe() {}
    disconnect() {
      disconnects++;
    }
  }
  Object.assign(globalThis, {
    document: { createElement: () => new Card() },
    IntersectionObserver: Observer,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "IntersectionObserver");
  });
  const body = new Card();
  const intro = "First paragraph.\n\n".repeat(500);
  const rest = "~~~txt\n" + "line\n\n".repeat(2000) + "~~~\n\n最后一行";
  const texts: string[] = [];
  const disposed: string[] = [];
  const render: RenderService = {
    async into(el, text, context) {
      assert.equal(context?.readOnly, true);
      el.textContent = text;
      texts.push(text);
      const cleanups: Array<() => unknown> = [];
      return {
        onDispose(fn: () => unknown) {
          cleanups.push(fn);
        },
        async dispose() {
          disposed.push(text);
          for (const cleanup of cleanups) {
            await cleanup();
          }
        },
      } as RenderPass;
    },
  };
  const pass = await renderPreview({
    body: body as unknown as HTMLElement,
    resource: {
      kind: "note",
      source: "file:///A.md",
      url: "",
      text: intro + rest,
    },
    href: "A",
    render,
  });
  assert.deepEqual(texts, [intro]);
  nearEnd();
  nearEnd();
  await Promise.resolve();
  assert.deepEqual(texts, [intro, intro + rest]);
  assert.equal(body.children.length, 1);
  assert.equal(body.children[0]?.textContent, intro + rest);
  assert.equal(body.parentElement.scrollTop, 516);
  await pass?.dispose();
  assert.deepEqual(disposed, texts);
  assert.ok(disconnects > 0);
});
