import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageTextSnapshot } from "@embedpdf/engine";
import { NavigationIntent } from "../../src/shared/navigation-intent";
import * as placeRects from "../../src/webview/place-rects";
import { fakeReact } from "./support/fake-react";
import { loadHook } from "./support/load-hook";

const PAGE = "Scaled dot-product attention computes the compatibility.";
const GLYPH = 6;
const LINE = 12;
/** One 6 x 12 point box per character, on one line: enough to see which characters were found. */
const layout = {
  segments: ({ start, count }: { start: number; count: number }) => [
    {
      rect: {
        x: start * GLYPH,
        y: LINE,
        width: count * GLYPH,
        height: LINE,
      },
    },
  ],
};
const snapshot: PageTextSnapshot = { text: PAGE, charCount: PAGE.length };
const ref = { objectNumber: 7 };

function fakeText(failing = false) {
  const reads: unknown[] = [];
  return {
    reads,
    textOf: async (page: unknown) => {
      reads.push(page);
      if (failing) {
        throw new Error("copy forbidden");
      }
      return snapshot;
    },
    layoutOf: async () => layout,
  };
}

/** The document as the resolver reads it: the fake text, and a page whose crop box is its own size. */
function fakeSource(text: ReturnType<typeof fakeText>) {
  return { ...text, crop: () => [0, 0, 600, 800] };
}

function load(hooks = fakeReact()) {
  let source: ReturnType<typeof fakeSource> | null = null;
  const module = loadHook("passage-link.ts", {
    react: hooks.react,
    "@embedpdf/react/runtime": {
      useDocuments: () => ({
        getPage: (index: number) => (index === 4 ? { ref } : undefined),
      }),
    },
    "./place-rects": placeRects,
    "./place-source": {
      usePlaceSource: () => source,
      useOpenPlaceSource: () => undefined,
    },
  });
  return {
    module,
    hooks,
    provide: (next: ReturnType<typeof fakeText>) => {
      source = fakeSource(next);
    },
  };
}

type Show = (
  location: unknown,
  top?: number,
  left?: number,
  instant?: boolean,
) => void;

function harness(provided: ReturnType<typeof fakeText> | null) {
  const { module, hooks, provide } = load();
  if (provided) {
    provide(provided);
  }
  const intent = new NavigationIntent();
  const calls: unknown[][] = [];
  const navigation = {
    intent,
    show: (...args: unknown[]) => calls.push(["show", ...args]),
    revealPassage: (page: number, rects: readonly (readonly number[])[]) =>
      calls.push(["revealPassage", page, [...rects].map((rect) => [...rect])]),
  };
  const use = module.useShowWithPlace as (nav: unknown) => Show;
  const render = (): Show => hooks.render(() => use(navigation));
  return { render, intent, calls, provide };
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const passage = { textStart: "dot-product attention" };

test("the lines of a passage are the boxes of the characters the link names", async () => {
  const { module } = load();
  const boxes = module.placeBoxes as (
    source: unknown,
    page: unknown,
    place: unknown,
  ) => Promise<number[][] | undefined>;
  const at = PAGE.indexOf("dot-product");
  const found = await boxes(fakeText(), ref, { textFragment: passage });
  assert.deepEqual(found && [...found].map((rect) => [...rect]), [
    [at * GLYPH, LINE, (at + passage.textStart.length) * GLYPH, 2 * LINE],
  ]);
  assert.equal(
    await boxes(fakeText(), ref, { textFragment: { textStart: "absent" } }),
    undefined,
  );
  assert.equal(
    await boxes(fakeText(true), ref, { textFragment: passage }),
    undefined,
  );
});

test("a location with a passage shows its page at once, then scrolls to the passage", async () => {
  const text = fakeText();
  const view = harness(text);
  const show = view.render();
  show({ page: 5, textFragment: passage });
  assert.deepEqual(view.calls, [
    [
      "show",
      { page: 5, textFragment: passage },
      undefined,
      undefined,
      undefined,
    ],
  ]);
  await tick();
  const at = PAGE.indexOf("dot-product");
  assert.deepEqual(view.calls[1], [
    "revealPassage",
    5,
    [[at * GLYPH, LINE, (at + passage.textStart.length) * GLYPH, 2 * LINE]],
  ]);
  assert.deepEqual(text.reads, [ref]);
});

test("a location with no place, or a box alone, reads no page text", async () => {
  const text = fakeText();
  const view = harness(text);
  const show = view.render();
  const viewRect = { left: 1, top: 2, width: 3, height: 4 };
  show({ page: 5 });
  show({ page: 5, viewRect });
  await tick();
  assert.deepEqual(text.reads, []);
  // The box goes with the move, which flashes it itself (navigation.ts).
  assert.deepEqual(view.calls, [
    ["show", { page: 5 }, undefined, undefined, undefined],
    ["show", { page: 5, viewRect }, undefined, undefined, undefined],
  ]);
});

test("a link's passage comes before its box", async () => {
  const view = harness(fakeText());
  view.render()({
    page: 5,
    viewRect: { left: 1, top: 2, width: 3, height: 4 },
    textFragment: passage,
  });
  await tick();
  // The move does not get the box: it would flash it before the words are found.
  // JSON: the hook's object is from another realm, its box left undefined.
  assert.equal(
    JSON.stringify(view.calls[0]?.[1]),
    JSON.stringify({ page: 5, textFragment: passage }),
  );
  const at = PAGE.indexOf("dot-product");
  assert.equal((view.calls[1]?.[2] as number[][])[0]?.[0], at * GLYPH);
});

test("a rect= link is revealed and flashed as its box", async () => {
  const view = harness(fakeText());
  view.render()({ page: 5, rect: [10, 700, 30, 750] });
  await tick();
  assert.deepEqual(view.calls[1], ["revealPassage", 5, [[10, 50, 30, 100]]]);
});

test("a passage that is not on its page leaves the page shown", async () => {
  const view = harness(fakeText());
  view.render()({ page: 5, textFragment: { textStart: "absent words" } });
  await tick();
  assert.deepEqual(
    view.calls.map(([name]) => name),
    ["show"],
  );
});

test("a reader who has moved on before the passage is found keeps their place", async () => {
  const view = harness(fakeText());
  const show = view.render();
  view.intent.advance();
  show({ page: 5, textFragment: passage });
  view.intent.advance();
  await tick();
  assert.deepEqual(
    view.calls.map(([name]) => name),
    ["show"],
  );
});

test("a passage asked for before the page text can be read is scrolled to once it can", async () => {
  const view = harness(null);
  const show = view.render();
  show({ page: 5, textFragment: passage });
  await tick();
  assert.equal(view.calls.length, 1);
  view.provide(fakeText());
  view.render();
  await tick();
  assert.equal(view.calls[1]?.[0], "revealPassage");
});
