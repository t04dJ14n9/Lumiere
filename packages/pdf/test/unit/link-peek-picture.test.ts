import assert from "node:assert/strict";
import { test } from "node:test";
import { PeekPictures } from "../../src/webview/link-peek-picture";
import type { PeekPage } from "../../src/webview/link-peek-picture";

const REF = { objectNumber: 7 } as never;
const PAGE: PeekPage = {
  ref: REF,
  size: { width: 600, height: 800 },
  rotation: 0,
};

function fake() {
  const renders: { options: Record<string, unknown> }[] = [];
  const revoked: string[] = [];
  const render = {
    renderPage: async (_page: unknown, options: Record<string, unknown>) => {
      renders.push({ options });
      const url = `blob:${renders.length}`;
      return {
        objectUrl: async () => ({ url, revoke: () => revoked.push(url) }),
      };
    },
  };
  return { renders, revoked, render: render as never };
}

/** A text layout with no characters: the crop is the page's whole width. */
const noText = {
  layoutOf: async () => ({ charCount: 0, runs: [] }) as never,
  textOf: async () => ({ text: "", charCount: 0 }) as never,
};

const request = (overrides: object = {}) => ({
  page: PAGE,
  point: { y: 300 },
  scale: 1,
  dpr: 2,
  view: { width: 1000, height: 900 },
  room: 600,
  colors: "normal",
  ...overrides,
});

const live = () => new AbortController().signal;

test("draws the crop at the screen's pixel ratio", async () => {
  const { renders, render } = fake();
  const picture = await new PeekPictures(render, noText).draw(
    request(),
    live(),
  );
  assert.equal(picture?.width, 600);
  assert.equal(picture?.height, 200);
  assert.deepEqual(renders[0]!.options.rect, {
    x: 0,
    y: 276,
    width: 600,
    height: 200,
  });
  assert.equal(renders[0]!.options.width, 1200);
  assert.equal(renders[0]!.options.includeAnnotations, true);
});

test("a link to a figure's caption shows the figure above it", async () => {
  const words = "See Figure 1 there\r\nFigure 2: The model";
  const glyphs = [...words].map((_, index) => ({
    loose: { x: 60 + index, y: index < 20 ? 280 : 306, width: 5, height: 10 },
  }));
  const text = {
    layoutOf: async () =>
      ({ charCount: words.length, runs: [{ start: 0, glyphs }] }) as never,
    textOf: async () => ({ text: words, charCount: words.length }) as never,
  };
  const topOf = async (y: number) => {
    const { renders, render } = fake();
    await new PeekPictures(render, text).draw(
      request({ point: { y } }),
      live(),
    );
    return renders[0]!.options.rect as { y: number; height: number };
  };
  const { y, height } = await topOf(300);
  assert.deepEqual([Math.round(y), Math.round(height)], [18, 352]);
  // The words "Figure 1" inside a line are no caption.
  assert.equal((await topOf(270)).height, 200);
});

test("a narrow window shrinks the picture, keeping its shape", async () => {
  const { renders, render } = fake();
  const picture = await new PeekPictures(render, noText).draw(
    request({ scale: 3, view: { width: 332, height: 900 } }),
    live(),
  );
  assert.equal(picture?.width, 300);
  assert.equal(picture?.height, 100);
  assert.equal(renders[0]!.options.width, 600);
});

test("the card fits above or below its link, so it never covers it", async () => {
  const { render } = fake();
  const picture = await new PeekPictures(render, noText).draw(
    request({ room: 132 }),
    live(),
  );
  assert.equal(picture?.height, 100);
  assert.equal(picture?.width, 300);
});

test("a link elsewhere with room enough draws nothing again", async () => {
  const { renders, render } = fake();
  const pictures = new PeekPictures(render, noText);
  await pictures.draw(request(), live());
  await pictures.draw(request({ room: 500 }), live());
  assert.equal(renders.length, 1);
});

test("a destination is drawn once, and again for other page colours", async () => {
  const { renders, render } = fake();
  const pictures = new PeekPictures(render, noText);
  const first = await pictures.draw(request(), live());
  assert.equal(await pictures.draw(request(), live()), first);
  assert.equal(renders.length, 1);
  await pictures.draw(request({ colors: "dark" }), live());
  assert.equal(renders.length, 2);
});

test("a picture cancelled before it is drawn is not rendered or kept", async () => {
  const { renders, render } = fake();
  const pictures = new PeekPictures(render, noText);
  const controller = new AbortController();
  const drawing = pictures.draw(request(), controller.signal);
  controller.abort();
  assert.equal(await drawing, undefined);
  assert.equal(renders.length, 0);
});

test("a picture cancelled while rendered is let go", async () => {
  const controller = new AbortController();
  const revoked: string[] = [];
  const render = {
    renderPage: async (_page: unknown, options: { signal: AbortSignal }) => {
      assert.equal(options.signal, controller.signal);
      controller.abort();
      return {
        objectUrl: async () => ({
          url: "blob:x",
          revoke: () => revoked.push("blob:x"),
        }),
      };
    },
  };
  const pictures = new PeekPictures(render as never, noText);
  assert.equal(await pictures.draw(request(), controller.signal), undefined);
  assert.deepEqual(revoked, ["blob:x"]);
});

test("a page that cannot be drawn shows no picture; one without readable text still does", async () => {
  const refused = {
    renderPage: async () => Promise.reject(new Error("permission-denied")),
  };
  assert.equal(
    await new PeekPictures(refused as never, noText).draw(request(), live()),
    undefined,
  );
  const { render } = fake();
  const noRead = {
    ...noText,
    layoutOf: async () => Promise.reject(new Error("no")),
  };
  assert.ok(await new PeekPictures(render, noRead).draw(request(), live()));
});

test("dispose lets the pictures go", async () => {
  const { revoked, render } = fake();
  const pictures = new PeekPictures(render, noText);
  await pictures.draw(request(), live());
  pictures.dispose();
  assert.deepEqual(revoked, ["blob:1"]);
});
