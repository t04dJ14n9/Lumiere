import type { ScrollDirection } from "./view-settings";

/** A page's box in the Stage's viewport px. */
export interface PageFrame<Page> {
  page: Page;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The page nearest a viewport point, the one under it if any (a point past
 * the paper, in a gap or beyond the last page has none under it). The first
 * of equals wins.
 */
export function nearestPage<Page>(
  frames: readonly PageFrame<Page>[],
  point: { x: number; y: number },
): Page | undefined {
  let nearest: Page | undefined;
  let nearestGap = Infinity;
  for (const frame of frames) {
    const gap = Math.hypot(
      Math.max(frame.left - point.x, 0, point.x - frame.right),
      Math.max(frame.top - point.y, 0, point.y - frame.bottom),
    );
    if (gap < nearestGap) {
      nearest = frame.page;
      nearestGap = gap;
    }
  }
  return nearest;
}

/**
 * Whether a drag held at an edge has gone past the end of a page's text on
 * that side: below its last character when held at the trailing edge
 * (`side` 1), above its first when held at the leading edge (`side` -1),
 * along the reading axis. `end` is where that character is, in the same px.
 * Text selection extends only to a character the pointer is near, so a
 * pointer past the text, in a margin or beyond the paper, extends nothing;
 * then the drag stands at that end of the text, as in an editor.
 */
export function isPastEnd(
  side: 1 | -1,
  pointer: { x: number; y: number },
  end: { x: number; y: number },
  direction: ScrollDirection,
): boolean {
  const axis = direction === "horizontal" ? "x" : "y";
  return side > 0 ? pointer[axis] > end[axis] : pointer[axis] < end[axis];
}
