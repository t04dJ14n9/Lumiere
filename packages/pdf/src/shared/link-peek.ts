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
/** Points of paper left beside the text. */
const SIDE_MARGIN = 8;
/** The narrowest gap between columns, in points. */
const MIN_GUTTER = 6;
/** How far below the target a line across both columns still counts. */
const TARGET_BAND = 24;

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
 */
export function peekCrop(page: {
  size: Size;
  rotation: Turn;
  point: PeekPoint;
  chars: readonly PageRect[];
}): { rect: PageRect; shown: Size } {
  const { size, rotation } = page;
  const sideways = rotation === 90 || rotation === 270;
  const view = sideways ? { width: size.height, height: size.width } : size;
  const point = turnPoint(page.point, size, rotation);
  const chars = page.chars.map((box) => turnRect(box, size, rotation));
  const height = view.height * CROP_HEIGHT;
  const above = (point.y ?? 0) - view.height * ABOVE_TARGET;
  const top = Math.min(Math.max(0, above), view.height - height);
  const [left, right] = textSpan(chars, view.width, point);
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
 * column of it that the destination's left is in. A left of 0 names no column:
 * it is what a PDF writes when it has none to give.
 */
function textSpan(
  chars: readonly PageRect[],
  pageWidth: number,
  point: PeekPoint,
): [number, number] {
  if (!chars.length) {
    return [0, pageWidth];
  }
  let left = Infinity;
  let right = -Infinity;
  for (const box of chars) {
    left = Math.min(left, box[0]);
    right = Math.max(right, box[2]);
  }
  const whole: [number, number] = [
    Math.max(0, left - SIDE_MARGIN),
    Math.min(pageWidth, right + SIDE_MARGIN),
  ];
  const gutter = point.x ? findGutter(chars, left, right) : undefined;
  if (!gutter || crossesAtTarget(chars, gutter, point.y)) {
    return whole;
  }
  const [start, end] = gutter;
  return point.x! < (start + end) / 2
    ? [whole[0], Math.min(start + SIDE_MARGIN, end)]
    : [Math.max(end - SIDE_MARGIN, start), whole[1]];
}

/**
 * The gap between two columns: the widest strip near the middle of the text
 * that hardly any character covers (a title or a wide caption may), with text
 * on both sides of it.
 */
function findGutter(
  chars: readonly PageRect[],
  left: number,
  right: number,
): [number, number] | undefined {
  const covered = new Array<number>(Math.ceil(right - left)).fill(0);
  for (const box of chars) {
    for (let x = Math.floor(box[0] - left); x < box[2] - left; x++) {
      covered[x] = (covered[x] ?? 0) + 1;
    }
  }
  const used = covered.filter((count) => count > 0).sort((a, b) => a - b);
  const few = (used[Math.floor(used.length / 2)] ?? 0) * 0.12;
  const margin = covered.length / 4;
  let widest: [number, number] | undefined;
  let start = 0;
  covered.forEach((count, x) => {
    if (count > few) {
      start = x + 1;
      return;
    }
    const end = x + 1;
    const wide = end - start >= MIN_GUTTER;
    const central = start > margin && end < covered.length - margin;
    const bounded = (covered[end] ?? 0) > few;
    if (wide && central && bounded && end - start > width(widest)) {
      widest = [start, end];
    }
  });
  return widest && [widest[0] + left, widest[1] + left];
}

function width(strip: [number, number] | undefined): number {
  return strip ? strip[1] - strip[0] : 0;
}

/** Whether the target's own lines run across the gutter: they belong to no column. */
function crossesAtTarget(
  chars: readonly PageRect[],
  [start, end]: [number, number],
  y: number | undefined,
): boolean {
  return (
    y !== undefined &&
    chars.some(
      ([left, top, right]) =>
        left < end && right > start && top >= y - 4 && top <= y + TARGET_BAND,
    )
  );
}
