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
