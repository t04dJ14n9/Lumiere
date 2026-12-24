/**
 * What the card of a link inside the PDF shows: a crop of the destination
 * page, as wide as the text (or the column the destination is in) and a
 * quarter of the page high, from a little above the target.
 */
import type { PageDestination } from "@embedpdf/engine-core/public";
import type { PageRect } from "./geometry";

/** A destination's point, as far as the file gives one. */
export interface PeekPoint {
  x?: number;
  y?: number;
}

export type Turn = 0 | 90 | 180 | 270;

interface Size {
  width: number;
  height: number;
}

/** Parts of the page's height: the crop, and what of it is above the target. */
const CROP_HEIGHT = 1 / 4;
const ABOVE_TARGET = 0.03;
/** The same for a figure's caption: the figure is above it. */
const FIGURE_HEIGHT = 0.36;
const CAPTION_HEIGHT = 0.08;
/** Points of paper left beside the text. */
const SIDE_MARGIN = 8;
/**
 * A gap between two columns of text: this wide in points, and this near the
 * middle of the page (a part of its width). The gaps of a table are not.
 */
const MIN_GUTTER = 6;
const MAX_GUTTER = 40;
const OFF_MIDDLE = 0.1;
/** The least of the page's width a crop of the whole text takes. */
const LEAST_WIDTH = 0.5;

export function peekPoint(destination: PageDestination): PeekPoint {
  const x = "x" in destination ? destination.x : null;
  const y = "y" in destination ? destination.y : null;
  return { ...(x === null ? {} : { x }), ...(y === null ? {} : { y }) };
}

/** A page-space rect as it lies on the page shown turned `turn` degrees clockwise. */
export function turnRect(
  [left, top, right, bottom]: PageRect,
  { width, height }: Size,
  turn: Turn,
): PageRect {
  switch (turn) {
    case 90:
      return [height - bottom, left, height - top, right];
    case 180:
      return [width - right, height - bottom, width - left, height - top];
    case 270:
      return [top, width - right, bottom, width - left];
    default:
      return [left, top, right, bottom];
  }
}

/**
 * The part of the page to draw (`rect`, in page space) and its size in points
 * as it is shown. `chars` are the page's character boxes, in page space.
 * `caption` is where the destination is a figure's caption, as LaTeX has it
 * for "Figure 2": then the crop is the figure above and the caption's start.
 */
export function peekCrop(page: {
  size: Size;
  rotation: Turn;
  point: PeekPoint;
  chars: readonly PageRect[];
  caption?: PageRect | undefined;
}): { rect: PageRect; shown: Size } {
  const { size, rotation } = page;
  const sideways = rotation === 90 || rotation === 270;
  const view = sideways ? { width: size.height, height: size.width } : size;
  const point = turnPoint(page.point, size, rotation);
  const chars = page.chars.map((box) => turnRect(box, size, rotation));
  const caption = page.caption && turnRect(page.caption, size, rotation);
  const height =
    view.height * (caption ? FIGURE_HEIGHT + CAPTION_HEIGHT : CROP_HEIGHT);
  const above = caption
    ? caption[1] - view.height * FIGURE_HEIGHT
    : (point.y ?? 0) - view.height * ABOVE_TARGET;
  const top = Math.min(Math.max(0, above), view.height - height);
  const [left, right] = cropSpan(chars, view.width, {
    left: point.x,
    top,
    bottom: top + height,
  });
  const back = ((360 - rotation) % 360) as Turn;
  return {
    rect: turnRect([left, top, right, top + height], view, back),
    shown: { width: right - left, height },
  };
}

/** A coordinate the file leaves out stays left out, on whichever axis it turns to. */
function turnPoint({ x, y }: PeekPoint, size: Size, rotation: Turn): PeekPoint {
  const [shownX, shownY] = turnRect(
    [x ?? NaN, y ?? NaN, x ?? NaN, y ?? NaN],
    size,
    rotation,
  );
  return {
    ...(Number.isNaN(shownX) ? {} : { x: shownX }),
    ...(Number.isNaN(shownY) ? {} : { y: shownY }),
  };
}

/**
 * From where to where the crop reaches across the page: the text, or the
 * column of it that the destination's left is in, where the crop itself is set
 * in two columns. A left of 0 names no column: it is what a PDF writes when it
 * has none to give. Little text says nothing of a figure's width, so then the
 * whole page.
 */
function cropSpan(
  chars: readonly PageRect[],
  pageWidth: number,
  crop: { left: number | undefined; top: number; bottom: number },
): [number, number] {
  let left = Infinity;
  let right = -Infinity;
  for (const box of chars) {
    left = Math.min(left, box[0]);
    right = Math.max(right, box[2]);
  }
  const whole: [number, number] =
    right - left < pageWidth * LEAST_WIDTH
      ? [0, pageWidth]
      : [
          Math.max(0, left - SIDE_MARGIN),
          Math.min(pageWidth, right + SIDE_MARGIN),
        ];
  const gutter =
    crop.left && chars.length
      ? findGutter(chars, { left, right, pageWidth })
      : undefined;
  const band = chars.filter(
    ([, top, , bottom]) => bottom > crop.top && top < crop.bottom,
  );
  if (!gutter || !isTwoColumns(band, gutter)) {
    return whole;
  }
  const [start, end] = gutter;
  return crop.left! < (start + end) / 2
    ? [Math.max(0, left - SIDE_MARGIN), Math.min(start + SIDE_MARGIN, end)]
    : [
        Math.max(end - SIDE_MARGIN, start),
        Math.min(pageWidth, right + SIDE_MARGIN),
      ];
}

/**
 * The gap between two columns: the widest narrow strip near the middle of the
 * page that hardly any character covers (a title or a wide caption may), with
 * text on both sides of it.
 */
function findGutter(
  chars: readonly PageRect[],
  {
    left,
    right,
    pageWidth,
  }: { left: number; right: number; pageWidth: number },
): [number, number] | undefined {
  const covered = new Array<number>(Math.ceil(right - left)).fill(0);
  for (const box of chars) {
    for (let x = Math.floor(box[0] - left); x < box[2] - left; x++) {
      covered[x] = (covered[x] ?? 0) + 1;
    }
  }
  const used = covered.filter((count) => count > 0).sort((a, b) => a - b);
  const few = (used[Math.floor(used.length / 2)] ?? 0) * 0.12;
  let widest: [number, number] | undefined;
  let start = 0;
  covered.forEach((count, x) => {
    if (count > few) {
      start = x + 1;
      return;
    }
    const end = x + 1;
    const narrow = end - start >= MIN_GUTTER && end - start <= MAX_GUTTER;
    const offMiddle = Math.abs(left + (start + end) / 2 - pageWidth / 2);
    const central = offMiddle <= pageWidth * OFF_MIDDLE;
    const bounded = (covered[end] ?? 0) > few;
    if (narrow && central && bounded && end - start > width(widest)) {
      widest = [start, end];
    }
  });
  return widest && [widest[0] + left, widest[1] + left];
}

function width(strip: [number, number] | undefined): number {
  return strip ? strip[1] - strip[0] : 0;
}

/**
 * Whether there is text on both sides of the gutter and no line runs across
 * it. A line runs across when it has a character well inside the gutter (not
 * one that merely sticks out of its column) and text on both sides: a page
 * number between the columns does not.
 */
function isTwoColumns(
  chars: readonly PageRect[],
  [start, end]: [number, number],
): boolean {
  const before = chars.filter((box) => box[2] <= start);
  const after = chars.filter((box) => box[0] >= end);
  const inset = (end - start) / 4;
  const onLineOf = (side: PageRect[], [, top, , bottom]: PageRect): boolean =>
    side.some((other) => other[1] < bottom && other[3] > top);
  return (
    before.length > 0 &&
    after.length > 0 &&
    !chars.some(
      (box) =>
        box[0] < end - inset &&
        box[2] > start + inset &&
        onLineOf(before, box) &&
        onLineOf(after, box),
    )
  );
}
