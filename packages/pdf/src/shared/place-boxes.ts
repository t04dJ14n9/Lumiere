/** The boxes links name (`rect=`, `annotation=`, `viewrect=`), in page space. */
import type { ViewRect } from "./geometry";
import type { CropBox } from "./item-map";
import type { SegmentRect } from "./line-rects";

/**
 * A box in PDF user space, any two opposite corners, as points from the crop
 * box's top left, y down. Page space is unturned; the viewer turns the page.
 */
export function userRectBox(
  [x1, y1, x2, y2]: readonly [number, number, number, number],
  [left, , , top]: CropBox,
): SegmentRect {
  return {
    x: Math.min(x1, x2) - left,
    y: top - Math.max(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

export function viewRectBox({
  left,
  top,
  width,
  height,
}: ViewRect): SegmentRect {
  return { x: left, y: top, w: width, h: height };
}

/**
 * What of a box lies on the page, or nothing: a mistyped link must not lay a
 * click target over the pages after it.
 */
export function clipToPage(
  box: SegmentRect,
  [left, bottom, right, top]: CropBox,
): SegmentRect | undefined {
  const x = Math.max(box.x, 0);
  const y = Math.max(box.y, 0);
  const w = Math.min(box.x + box.w, right - left) - x;
  const h = Math.min(box.y + box.h, top - bottom) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : undefined;
}
