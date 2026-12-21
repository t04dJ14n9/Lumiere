import test from "node:test";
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
