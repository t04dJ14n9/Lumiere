import test, { type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import type { Resources } from "../resources/api";
import assert from "node:assert/strict";
import { linkPreviews } from "./controller";
import { previewPlacement } from "./popup";

class Target extends EventTarget {
  dataset = { href: "Note" };
  classList = { contains: () => false };
  closest(selector: string) {
    return selector.startsWith("a[") ? this : null;
  }
  contains(other: unknown) {
    return other === this;
  }
}

test("a steady hover tolerates pointer jitter and Escape cancels a pending card", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const link = new Target();
  const doc = Object.assign(new EventTarget(), { querySelector: () => null });
  const win = new EventTarget();
  Object.assign(globalThis, { document: doc, window: win, Element: Target });
  t.after(() => {
    for (const key of ["document", "window", "Element"]) {
      Reflect.deleteProperty(globalThis, key);
    }
  });
  let opened = 0;
  // Count the instant a preview is requested, before building any DOM.
  const root = link as unknown as HTMLElement;
  let plain = false;
  const controller = linkPreviews(
    root,
    () => {
      throw new Error("unexpected render");
    },
    undefined,
    () => plain,
  );
  t.after(() => controller.dispose());
  Object.defineProperty(link.dataset, "href", {
    get: () => {
      opened++;
      return "https://example.org";
    },
  });
  const move = () =>
    link.dispatchEvent(
      Object.assign(new Event("mousemove"), { ctrlKey: true }),
    );
  const escape = () =>
    doc.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  move();
  escape();
  t.mock.timers.tick(400);
  assert.equal(opened, 0, "Escape cancelled the queued preview");
  move();
  t.mock.timers.tick(200);
  move();
  t.mock.timers.tick(110);
  assert.equal(
    opened,
    1,
    "small movements over one link do not delay the preview",
  );
  move();
  win.dispatchEvent(new Event("blur"));
  t.mock.timers.tick(400);
  assert.equal(opened, 1);
  link.dispatchEvent(new Event("mousemove"));
  t.mock.timers.tick(300);
  assert.equal(opened, 1);
  plain = true;
  link.dispatchEvent(new Event("mousemove"));
  t.mock.timers.tick(300);
  assert.equal(opened, 2);
});

test("previews grow away from their link, including in a short editor", () => {
  assert.deepEqual(previewPlacement({ top: 500, bottom: 520 }, 600), {
    bottom: 106,
    maxHeight: 400,
  });
  assert.deepEqual(previewPlacement({ top: 220, bottom: 240 }, 480), {
    top: 246,
    maxHeight: 226,
  });
  assert.deepEqual(previewPlacement({ top: 4, bottom: 24 }, 800), {
    top: 30,
    maxHeight: 400,
  });
});

function previewFixture(t: TestContext, load?: Resources["load"]) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { window } = new JSDOM(
    '<main><a href="A">A</a><a href="B">B</a></main>',
  );
  const { document } = window;
  const root = document.querySelector("main")!;
  const globals = globalThis as Record<string, unknown>;
  const keys = [
    "document",
    "window",
    "Element",
    "AbortController",
    "innerWidth",
    "innerHeight",
  ] as const;
  const previous = keys.map((key) => globals[key]);
  for (const key of keys) {
    globals[key] = window[key];
  }
  const previews = linkPreviews(root, () => ({
    resources: {
      load: load ?? (async (href) => ({ kind: "file", source: href, url: "" })),
    },
    render: {
      async into() {
        throw new Error("unexpected render");
      },
    },
    open() {},
  }));
  t.after(() => {
    previews.dispose();
    window.close();
    keys.forEach((key, index) => {
      globals[key] = previous[index];
    });
  });
  const [first, second] = root.querySelectorAll("a");
  const move = (target: Element) => {
    for (const event of ["mouseover", "mousemove"]) {
      target.dispatchEvent(
        new window.MouseEvent(event, { bubbles: true, ctrlKey: true }),
      );
    }
  };
  const titles = () =>
    Array.from(
      root.querySelectorAll(".link-preview-title"),
      (el) => el.textContent,
    );
  const tick = (ms: number) => t.mock.timers.tick(ms);
  move(first!);
  tick(300);
  assert.deepEqual(titles(), ["A"]);
  return {
    document,
    root,
    first: first!,
    second: second!,
    move,
    tick,
    titles,
    previews,
  };
}

test("leaving one preview for a steady second hover preserves the new timer and ignores late content", async (t) => {
  let rejectFirst!: (error: Error) => void;
  const { root, second, move, tick, titles } = previewFixture(
    t,
    async (href) => {
      if (href === "A") {
        return new Promise<never>((_, reject) => {
          rejectFirst = reject;
        });
      }
      return { kind: "file", source: href, url: "" };
    },
  );
  move(second);
  tick(200);
  assert.deepEqual(titles(), []);
  tick(100);
  assert.deepEqual(titles(), ["B"]);
  rejectFirst(new Error("stale A"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(root.querySelectorAll(".link-preview").length, 1);
  assert.match(
    root.querySelector(".link-preview-body")!.textContent!,
    /FILE attachment/,
  );
});

test("leaving the second link during its delay cancels the pending preview", (t) => {
  const { root, second, move, tick, titles } = previewFixture(t);
  move(second);
  tick(250);
  move(root);
  tick(300);
  assert.deepEqual(titles(), []);
});

test("returning to a card or focusing it from the keyboard cancels its replacement", (t) => {
  const { root, first, second, document, move, tick, titles, previews } =
    previewFixture(t);
  move(second);
  tick(100);
  move(root.querySelector(".link-preview")!);
  tick(300);
  assert.deepEqual(titles(), ["A"]);
  move(second);
  tick(100);
  previews.preview(first);
  const button = root.querySelector("button");
  assert.equal(document.activeElement, button);
  tick(300);
  move(second);
  tick(300);
  assert.deepEqual(titles(), ["A"]);
  assert.equal(document.activeElement, button);
});
