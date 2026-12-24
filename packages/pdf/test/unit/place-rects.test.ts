import assert from "node:assert/strict";
import { test } from "node:test";
import { createItemMap } from "../../src/shared/item-map";
import { userRectBox } from "../../src/shared/place-boxes";
import { workerStart } from "../../src/webview/pdfjs";
import {
  namesPlace,
  placeRects,
  resolvePlaces,
} from "../../src/webview/place-rects";
import type { PlaceSource } from "../../src/webview/place-source";

/** A page of one line, "Hello world", in 10 point glyphs from x = 100 at the top. */
const TEXT = "Hello world";
const page = { objectNumber: 3 } as never;

function source(overrides: Partial<PlaceSource> = {}) {
  const asked: string[] = [];
  const base: PlaceSource = {
    textOf: async () => ({ text: TEXT, charCount: TEXT.length }),
    layoutOf: async () =>
      ({
        segments: ({ start, count }: { start: number; count: number }) => [
          {
            rect: { x: 100 + 10 * start, y: 90, width: 10 * count, height: 12 },
          },
        ],
      }) as never,
    crop: () => [0, 0, 600, 800],
    itemMap: async () => {
      asked.push("items");
      return createItemMap(
        [
          {
            str: TEXT,
            transform: [10, 0, 0, 10, 100, 700],
            width: 110,
            height: 10,
            vertical: false,
          },
        ],
        [...TEXT].map((char, index) =>
          char === " " ? undefined : { text: char, x: 105 + 10 * index, y: 97 },
        ),
        [0, 0, 600, 800],
      );
    },
    annotationRect: async (_page, id) => {
      asked.push(id);
      return id === "12R" ? [40, 500, 140, 520] : undefined;
    },
    dispose: () => undefined,
    ...overrides,
  };
  return { asked, source: base };
}

test("a user space box is measured from the crop box's top left, y down", () => {
  assert.deepEqual(userRectBox([140, 520, 40, 500], [20, 30, 620, 830]), {
    x: 20,
    y: 310,
    w: 100,
    h: 20,
  });
});

test("selection= paints the lines of the characters it numbers", async () => {
  const found = await placeRects(source().source, page, {
    selection: [0, 6, 0, 11],
  });
  assert.deepEqual(found, { rects: [{ x: 160, y: 90, w: 50, h: 12 }] });
});

test("annotation=, rect= and viewrect= are boxes, drawn by their edge", async () => {
  const at = source().source;
  assert.deepEqual(await placeRects(at, page, { annotation: "12R" }), {
    rects: [{ x: 40, y: 280, w: 100, h: 20 }],
    outline: true,
  });
  assert.deepEqual(await placeRects(at, page, { rect: [1, 700, 11, 720] }), {
    rects: [{ x: 1, y: 80, w: 10, h: 20 }],
    outline: true,
  });
  assert.deepEqual(
    await placeRects(at, page, {
      viewRect: { left: 1, top: 2, width: 3, height: 4 },
    }),
    { rects: [{ x: 1, y: 2, w: 3, h: 4 }], outline: true },
  );
});

test("the passage comes first and needs no PDF.js", async () => {
  const at = source();
  const found = await placeRects(at.source, page, {
    textFragment: { textStart: "Hello" },
    selection: [0, 6, 0, 11],
  });
  assert.deepEqual(found, { rects: [{ x: 100, y: 90, w: 50, h: 12 }] });
  assert.deepEqual(at.asked, []);
});

test("what cannot be found gives way to the next way", async () => {
  const failing = source({
    itemMap: async () => {
      throw new Error("PDF.js did not load");
    },
  }).source;
  const found = await placeRects(failing, page, {
    textFragment: { textStart: "absent" },
    selection: [0, 0, 0, 5],
    annotation: "99R",
    rect: [1, 700, 11, 720],
  });
  assert.deepEqual(found?.rects, [{ x: 1, y: 80, w: 10, h: 20 }]);
  assert.equal(
    await placeRects(failing, page, { selection: [0, 0, 0, 5] }),
    undefined,
  );
});

test("a page alone, or a colour, names no place", () => {
  assert.equal(namesPlace({ color: "red" }), false);
  assert.equal(namesPlace({ annotation: "1R" }), true);
});

test("a box is cut to the page, and one wholly off it names nothing", async () => {
  const at = source().source;
  const huge = [-100000, -100000, 100000, 100000] as const;
  assert.deepEqual(await placeRects(at, page, { rect: [...huge] }), {
    rects: [{ x: 0, y: 0, w: 600, h: 800 }],
    outline: true,
  });
  assert.deepEqual(
    await placeRects(at, page, {
      viewRect: { left: 590, top: -5, width: 100, height: 10 },
    }),
    { rects: [{ x: 590, y: 0, w: 10, h: 5 }], outline: true },
  );
  assert.equal(
    await placeRects(at, page, { rect: [700, 100, 800, 200] }),
    undefined,
  );
});

test("a link waiting for PDF.js holds back no other highlight", async () => {
  const { source: slow } = source({
    itemMap: () => new Promise(() => undefined),
  });
  const painted: string[][] = [];
  const hit = (place: object, notePath: string) =>
    ({ notePath, page: 1, ...place }) as never;
  void resolvePlaces({
    source: slow,
    page,
    hits: [
      hit({ selection: [0, 0, 0, 5] }, "slow.md"),
      hit({ textFragment: { textStart: "Hello" } }, "quick.md"),
    ],
    paint: (places) => painted.push(places.map(({ hit }) => hit.notePath)),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(painted, [["quick.md"]]);
});

test("a PDF.js worker that fails or stays silent is given up", async () => {
  const worker = () =>
    Object.assign(new EventTarget(), {
      terminated: false,
      terminate() {
        this.terminated = true;
      },
    });
  const ready = worker();
  const started = workerStart(ready, 1000);
  ready.dispatchEvent(new Event("message"));
  await started;
  assert.equal(ready.terminated, false);

  const broken = worker();
  const failed = workerStart(broken, 1000);
  broken.dispatchEvent(new Event("error"));
  await assert.rejects(failed, /did not start/);
  assert.equal(broken.terminated, true);

  const silent = worker();
  await assert.rejects(workerStart(silent, 1), /did not start/);
  assert.equal(silent.terminated, true);
});
