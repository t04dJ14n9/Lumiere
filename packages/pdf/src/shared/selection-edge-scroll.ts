import type { ScrollDirection, ScrollMode } from "./view-settings";

/**
 * How close to the viewer's leading or trailing edge, in Stage viewport CSS
 * pixels, a text-selection drag must hold the pointer before the view moves
 * on its own (the browser's own drag-select autoscroll does the same).
 */
export const EDGE_ZONE_PX = 32;
/** The fastest the view scrolls under a held selection, in CSS px per frame. */
const MAX_SCROLL_PX = 24;
const MIN_SCROLL_PX = 2;
/**
 * In page-by-page scrolling, how long the pointer must stay at an edge the
 * page can no longer scroll past before the page turns: a drag that only
 * brushes the edge must not turn a page.
 */
export const EDGE_TURN_DWELL_MS = 450;
/**
 * Held on, how long before each further turn: long enough to see the new
 * page and move onto it before it is turned past.
 */
export const EDGE_TURN_REPEAT_MS = 900;

export interface EdgeView {
  width: number;
  height: number;
  /** How far the view can still scroll toward the start and the end. */
  room: { back: number; forward: number };
}

export interface EdgeInput {
  /** The pointer in Stage viewport CSS px; it may lie outside the view. */
  pointer: { x: number; y: number };
  view: EdgeView;
  mode: ScrollMode;
  direction: ScrollDirection;
}

export type EdgeAction =
  | { type: "none" }
  | { type: "scroll"; dx: number; dy: number }
  | { type: "turn"; delta: 1 | -1 };

/**
 * How deep the pointer is in the edge zone along the reading axis: negative
 * toward the start (top, or left when reading horizontally), positive toward
 * the end, 0 outside the zone. Past the view's edge it keeps growing.
 */
export function edgePush(
  pointer: { x: number; y: number },
  view: { width: number; height: number },
  direction: ScrollDirection,
): number {
  const along = direction === "horizontal" ? pointer.x : pointer.y;
  const length = direction === "horizontal" ? view.width : view.height;
  if (along < EDGE_ZONE_PX) {
    return along - EDGE_ZONE_PX;
  }
  if (along > length - EDGE_ZONE_PX) {
    return along - (length - EDGE_ZONE_PX);
  }
  return 0;
}

/**
 * What a held text-selection drag does to the view each frame: scroll while
 * there is room toward the edge it holds; in page-by-page scrolling, once
 * the page has no room left that way, turn it after a dwell. Time comes in,
 * so the decision is testable without a clock.
 *
 * An edge holds only once the drag has come to it from elsewhere, as in
 * editors and browsers: a drag that begins on text inside the zone, and
 * stays there, selects as it always did. The zone arms when the pointer has
 * been out of it at any point of the drag, or past the view's edge (which
 * only a drag that began inside can reach), so feed `holds` the pointer's
 * press position as well as its moves.
 */
export class SelectionEdgeScroller {
  private isArmed = false;
  private blockedSince: number | undefined;
  /** Whether this hold has turned a page: further turns wait longer. */
  private hasTurned = false;

  /**
   * Note where the pointer is. True when it holds an armed edge, so the view
   * should move.
   */
  holds(
    pointer: { x: number; y: number },
    view: { width: number; height: number },
    direction: ScrollDirection,
  ): boolean {
    const push = edgePush(pointer, view, direction);
    this.isArmed ||= push === 0 || Math.abs(push) > EDGE_ZONE_PX;
    return this.isArmed && push !== 0;
  }

  next(input: EdgeInput, now: number): EdgeAction {
    if (!this.holds(input.pointer, input.view, input.direction)) {
      this.blockedSince = undefined;
      this.hasTurned = false;
      return { type: "none" };
    }
    const push = edgePush(input.pointer, input.view, input.direction);
    const forward = push > 0;
    const room = forward ? input.view.room.forward : input.view.room.back;
    if (room >= 1) {
      this.blockedSince = undefined;
      const amount = Math.min(room, scrollSpeed(push));
      return scrollAlong(input.direction, forward ? amount : -amount);
    }
    if (input.mode !== "paged") {
      return { type: "none" };
    }
    this.blockedSince ??= now;
    const dwell = this.hasTurned ? EDGE_TURN_REPEAT_MS : EDGE_TURN_DWELL_MS;
    if (now - this.blockedSince < dwell) {
      return { type: "none" };
    }
    this.blockedSince = now;
    this.hasTurned = true;
    return { type: "turn", delta: forward ? 1 : -1 };
  }
}

/** Faster the deeper the pointer is held into the zone, as browsers do. */
function scrollSpeed(push: number): number {
  const depth = Math.abs(push) / EDGE_ZONE_PX;
  return Math.max(
    MIN_SCROLL_PX,
    Math.min(MAX_SCROLL_PX, depth * MAX_SCROLL_PX),
  );
}

function scrollAlong(direction: ScrollDirection, amount: number): EdgeAction {
  return direction === "horizontal"
    ? { type: "scroll", dx: amount, dy: 0 }
    : { type: "scroll", dx: 0, dy: amount };
}
