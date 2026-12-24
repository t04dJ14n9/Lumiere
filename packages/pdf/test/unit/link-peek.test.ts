import assert from "node:assert/strict";
import { test } from "node:test";
import { peekCrop, peekPoint, turnRect } from "../../src/shared/link-peek";
import type { PageRect } from "../../src/shared/geometry";

const PAGE = { width: 600, height: 800 };
const ref = { objectNumber: 3 } as never;

/** Characters 5 wide and 10 tall filling the lines of a column. */
function column(
  left: number,
  right: number,
  top = 100,
  lines = 40,
): PageRect[] {
  const boxes: PageRect[] = [];
  for (let line = 0; line < lines; line++) {
    for (let x = left; x + 5 <= right; x += 5) {
      boxes.push([x, top + line * 14, x + 5, top + line * 14 + 10]);
    }
  }
  return boxes;
}

const twoColumns = [...column(60, 290), ...column(310, 540)];

function crop(
  point: { x?: number; y?: number },
  chars: PageRect[],
  rotation: 0 | 90 | 180 | 270 = 0,
) {
  return peekCrop({ size: PAGE, rotation, point, chars });
}

test("the point of a destination: XYZ, FitH, FitV, FitR, and the pointless ones", () => {
  const at = (rest: object) => peekPoint({ page: ref, ...rest } as never);
  assert.deepEqual(at({ kind: "xyz", x: 70, y: 200, zoom: null }), {
    x: 70,
    y: 200,
  });
  assert.deepEqual(at({ kind: "xyz", x: null, y: 200, zoom: null }), {
    y: 200,
  });
  assert.deepEqual(at({ kind: "fitH", y: 90 }), { y: 90 });
  assert.deepEqual(at({ kind: "fitBH", y: 90 }), { y: 90 });
  assert.deepEqual(at({ kind: "fitR", x: 5, y: 6, width: 7, height: 8 }), {
    x: 5,
    y: 6,
  });
  assert.deepEqual(at({ kind: "fit" }), {});
  assert.deepEqual(at({ kind: "fitV", x: 40 }), { x: 40 });
});

test("a crop is as wide as the text and a quarter page high, from just above the target", () => {
  const { rect } = crop({ y: 300 }, column(60, 540));
  assert.deepEqual(rect, [52, 276, 548, 476]);
});

test("a figure's caption is shown with the figure above it", () => {
  const caption: PageRect = [60, 500, 65, 510];
  const at = (rotation: 0 | 180, box: PageRect) =>
    peekCrop({
      size: PAGE,
      rotation,
      point: { y: 500 },
      chars: column(60, 540),
      caption: box,
    }).rect;
  assert.deepEqual(at(0, caption), [52, 212, 548, 564]);
  // On a page shown upside down, the figure is below it in page space.
  assert.deepEqual(at(180, [535, 290, 540, 300]), [52, 236, 548, 588]);
});

test("a link without a point shows the top of its page", () => {
  assert.deepEqual(crop({}, column(60, 540)).rect.slice(1, 4), [0, 548, 200]);
});

test("a target near the foot of the page keeps a whole crop on the page", () => {
  const { rect } = crop({ y: 790 }, column(60, 540));
  assert.deepEqual([rect[1], rect[3]], [600, 800]);
});

test("a page without text is cropped across the whole page", () => {
  assert.deepEqual(crop({ x: 70, y: 300 }, []).rect, [0, 276, 600, 476]);
});

test("two columns: the crop shows the column the destination's left is in", () => {
  const left = crop({ x: 60, y: 300 }, twoColumns).rect;
  assert.deepEqual([left[0], left[2]], [52, 298]);
  const right = crop({ x: 310, y: 300 }, twoColumns).rect;
  assert.deepEqual([right[0], right[2]], [302, 548]);
});

test("two columns: without a left, or with a left of 0, the whole text width", () => {
  for (const point of [{ y: 300 }, { x: 0, y: 300 }]) {
    const { rect } = crop(point, twoColumns);
    assert.deepEqual([rect[0], rect[2]], [52, 548]);
  }
});

test("a line across both columns at the target takes the whole text width", () => {
  const caption = column(60, 540, 300, 1);
  const chars = [
    ...twoColumns.filter((box) => box[1] < 290 || box[1] > 320),
    ...caption,
  ];
  const { rect } = crop({ x: 60, y: 296 }, chars);
  assert.deepEqual([rect[0], rect[2]], [52, 548]);
});

function span(point: { x?: number; y?: number }, chars: PageRect[]): number[] {
  const { rect } = crop(point, chars);
  return [rect[0], rect[2]];
}

test("a caption across both columns further down the crop takes the whole width", () => {
  const chars = [...column(60, 540, 440, 1), ...twoColumns];
  const body = chars.filter((box) => box[1] === 440 || box[1] >= 460);
  assert.deepEqual(span({ x: 60, y: 300 }, body), [52, 548]);
});

test("a figure with no text in the crop takes the whole width", () => {
  const below = [...column(60, 290, 520, 10), ...column(310, 540, 520, 10)];
  assert.deepEqual(span({ x: 60, y: 200 }, below), [52, 548]);
});

test("a page number in the gap does not undo the two columns", () => {
  const number: PageRect = [297, 760, 303, 770];
  const chars = [...twoColumns, ...column(60, 290, 660, 6), number];
  assert.deepEqual(span({ x: 310, y: 640 }, chars), [302, 548]);
});

test("text a little too long for its column does not undo the two columns", () => {
  const chars: PageRect[] = [...twoColumns, [290, 310, 292, 320]];
  assert.deepEqual(span({ x: 310, y: 300 }, chars), [302, 548]);
});

test("little text on a page does not narrow the crop: a figure page shows whole", () => {
  const pageNumber: PageRect[] = [[297, 760, 303, 770]];
  assert.deepEqual(span({ x: 60, y: 100 }, pageNumber), [0, 600]);
  assert.deepEqual(span({ x: 60, y: 300 }, column(250, 350, 300, 1)), [0, 600]);
});

test("a table of names and values is not taken for two columns", () => {
  const wideGap = [...column(72, 250), ...column(330, 420)];
  assert.deepEqual(span({ x: 72, y: 300 }, wideGap), [64, 428]);
  const offCentre = [...column(72, 190), ...column(205, 540)];
  assert.deepEqual(span({ x: 72, y: 300 }, offCentre), [64, 548]);
});

test("a single column with short lines is not taken for two", () => {
  const chars = [...column(60, 540, 100, 10), ...column(60, 200, 240, 30)];
  assert.deepEqual(span({ x: 60, y: 300 }, chars), [52, 548]);
});

test("a rect turns with its page and back", () => {
  const rect: PageRect = [10, 20, 30, 50];
  const turned = turnRect(rect, PAGE, 90);
  assert.deepEqual(turned, [750, 10, 780, 30]);
  assert.deepEqual(
    turnRect(turned, { width: PAGE.height, height: PAGE.width }, 270),
    rect,
  );
  assert.deepEqual(turnRect(rect, PAGE, 180), [570, 750, 590, 780]);
});

test("a turned page is cropped as it is shown: below the target, not beside it", () => {
  // Shown 800 wide and 600 high; the target is 300 down the shown page.
  const { rect, shown } = crop({ x: 300, y: 700 }, [], 90);
  assert.deepEqual(shown, { width: 800, height: 150 });
  assert.deepEqual(turnRect(rect, PAGE, 90), [0, 282, 800, 432]);
});
