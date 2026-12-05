import test from "node:test";
import assert from "node:assert/strict";
import {
  anchoredScrollLeft,
  imageBaseWidth,
  imageZoomStyle,
  zoomBarRoom,
  svgBaseWidth,
  viewBoxWidth,
  zoomBarFits,
  zoomedWidth,
} from "../../../src/shared/zoom-width";

test("a flowchart's width attribute is its width at 100 %", () => {
  assert.deepEqual(
    svgBaseWidth({ width: "1200", maxWidth: "", viewBox: "0 0 1200 300" }),
    { css: "1200px", px: 1200 },
  );
  assert.deepEqual(
    svgBaseWidth({ width: "640.5px", maxWidth: "", viewBox: null }),
    { css: "640.5px", px: 640.5 },
  );
});

test("a diagram that fills the column up to its max-width keeps both in its base", () => {
  // Gantt, journey, class, state and pie: width="100%" and an inline max-width.
  assert.deepEqual(
    svgBaseWidth({
      width: "100%",
      maxWidth: "713px",
      viewBox: "0 0 713 300",
    }),
    { css: "min(100%, 713px)", px: undefined },
  );
  assert.deepEqual(
    svgBaseWidth({ width: "100%", maxWidth: "", viewBox: "0 0 713 300" }),
    { css: "100%", px: undefined },
  );
});

test("without a usable width, the viewBox gives it", () => {
  assert.deepEqual(
    svgBaseWidth({ width: null, maxWidth: "", viewBox: "0 0 500 250" }),
    { css: "500px", px: 500 },
  );
  assert.deepEqual(
    svgBaseWidth({ width: "auto", maxWidth: "", viewBox: "0,0,500,250" }),
    { css: "500px", px: 500 },
  );
  assert.equal(
    svgBaseWidth({ width: null, maxWidth: "", viewBox: null }),
    undefined,
  );
});

test("viewBoxWidth reads the third number and refuses nonsense", () => {
  assert.equal(viewBoxWidth("0 0 400 100"), 400);
  assert.equal(viewBoxWidth("-5 -5 400 100"), 400);
  assert.equal(viewBoxWidth("0 0 0 100"), undefined);
  assert.equal(viewBoxWidth("0 0 x 100"), undefined);
  assert.equal(viewBoxWidth("0 0 400"), undefined);
  assert.equal(viewBoxWidth(null), undefined);
});

test("a fixed width scales by the zoom, in pixels", () => {
  const base = { css: "1200px", px: 1200 };
  assert.equal(zoomedWidth(base, 50), "600px");
  assert.equal(zoomedWidth(base, 150), "1800px");
  assert.equal(zoomedWidth({ css: "333px", px: 333 }, 133.33), "443.99px");
});

test("a width that follows the column scales by the zoom in CSS", () => {
  const base = { css: "min(100%, 713px)", px: undefined };
  assert.equal(zoomedWidth(base, 150), "calc(min(100%, 713px) * 1.5)");
  assert.equal(zoomedWidth(base, 33), "calc(min(100%, 713px) * 0.33)");
});

test("an image's width at 100 % is the width it shows, whatever set it", () => {
  // `![Pic|120](a.png)` of a 40 px picture: drawn at 120 px.
  assert.equal(
    imageBaseWidth({ shown: 120, authorWidth: undefined, naturalWidth: 40 }),
    120,
  );
  assert.equal(
    imageBaseWidth({ shown: 700, authorWidth: 300, naturalWidth: 1200 }),
    700,
  );
});

test("before the shown width is known, the one written in the source, else its own", () => {
  assert.equal(
    imageBaseWidth({ shown: 0, authorWidth: 300, naturalWidth: 1200 }),
    300,
  );
  assert.equal(
    imageBaseWidth({ shown: 0, authorWidth: undefined, naturalWidth: 1200 }),
    1200,
  );
});

test("an image that has not loaded has no width to scale yet", () => {
  assert.equal(
    imageBaseWidth({ shown: 0, authorWidth: undefined, naturalWidth: 0 }),
    undefined,
  );
  assert.equal(
    imageBaseWidth({ shown: 0, authorWidth: 0, naturalWidth: 0 }),
    undefined,
  );
});

test("the image follows the scaled base, independently of any extra toolbar room", () => {
  assert.deepEqual(imageZoomStyle(300, 200), {
    host: "calc(min(300px, 100%) * 2)",
    image: "min(600px, 200%)",
  });
  assert.deepEqual(imageZoomStyle(120, 25), {
    host: "calc(min(120px, 100%) * 0.25)",
    image: "min(30px, 100%)",
  });
});

test("zooming in keeps the point under the pointer in place", () => {
  // 100 px from the left edge of a 400 px element that becomes 800 px wide.
  assert.equal(
    anchoredScrollLeft({
      scrollLeft: 0,
      pointerX: 100,
      before: 400,
      after: 800,
    }),
    100,
  );
  assert.equal(
    anchoredScrollLeft({
      scrollLeft: 50,
      pointerX: 100,
      before: 400,
      after: 800,
    }),
    150,
  );
});

test("zooming out scrolls back toward the start, and the browser holds it at 0", () => {
  assert.equal(
    anchoredScrollLeft({
      scrollLeft: 300,
      pointerX: 400,
      before: 800,
      after: 400,
    }),
    100,
  );
});

test("a width that did not change, or has none, leaves the scroll alone", () => {
  assert.equal(
    anchoredScrollLeft({
      scrollLeft: 42,
      pointerX: 10,
      before: 400,
      after: 400,
    }),
    42,
  );
  assert.equal(
    anchoredScrollLeft({ scrollLeft: 42, pointerX: 10, before: 0, after: 400 }),
    42,
  );
});

test("an image holds the zoom buttons from 100 px wide and 80 px high, where their bar wraps inside it", () => {
  assert.equal(zoomBarFits(120, 120), true);
  assert.equal(zoomBarFits(100, 80), true);
  assert.equal(zoomBarFits(99, 200), false);
  assert.equal(zoomBarFits(300, 79), false);
  assert.equal(zoomBarFits(90, 90), false);
});

test("a size that is not known yet does not take the buttons away", () => {
  assert.equal(zoomBarFits(0, 0), true);
  assert.equal(zoomBarFits(300, 0), true);
  assert.equal(zoomBarFits(0, 300), true);
});

test("the room kept for a zoomed-out bar is at least the smallest image that holds it", () => {
  for (const font of [16, 40]) {
    const room = zoomBarRoom(font);
    assert.equal(zoomBarFits(room.width, room.height, font), true, `${font}`);
    assert.equal(zoomBarFits(room.width - 1, 500, font), false, `${font}`);
  }
  assert.deepEqual(zoomBarRoom(16), { width: 100, height: 88 });
});

test("the bar grows with the note's font, and so does the image that holds it", () => {
  // At 40 px the reset button alone is 108 px wide (3.6em of 30 px).
  assert.equal(zoomBarFits(100, 100, 40), false);
  assert.equal(zoomBarFits(250, 200, 40), true);
  // A smaller font keeps the 16 px sizes: the buttons' padding does not shrink.
  assert.equal(zoomBarFits(99, 200, 12), false);
  assert.equal(zoomBarFits(100, 80, 12), true);
});
