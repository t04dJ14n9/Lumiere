import type { ScrollDirection, ScrollMode } from "./view-settings";

/**
 * How close to the viewer's leading or trailing edge, in Stage viewport CSS
 * pixels, a text-selection drag must hold the pointer before the view moves
 * on its own (the browser's own drag-select autoscroll does the same).
 */
export const EDGE_ZONE_PX = 32;
/**
 * The fastest the view scrolls under a held selection, in CSS px per ms: 24
 * px a frame at 60 Hz, and the same speed at 120 or 144 Hz.
 */
const MAX_SCROLL_PX_PER_MS = 1.44;
const MIN_SCROLL_PX_PER_MS = 0.12;
/** The first frame of a hold has no frame before it to measure: assume 60 Hz. */
const FIRST_FRAME_MS = 1000 / 60;
/** A stalled frame (a busy page, a hidden tab) must not scroll a long way at once. */
const MAX_FRAME_MS = 50;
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
  | { type: "turn"; delta: 1 | -1 }
  /** Holds an edge, but the last pointer event's allowance is spent: stop the loop. */
  | { type: "sleep" };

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
 *
 * The view moves only on the strength of pointer events. Each real pointer
 * event with the button held (`pointerMoved`) allows at most one view-length
 * of scrolling and one page turn; once they are spent the loop sleeps until
 * the next event. A release the page never sees (outside VS Code's iframe,
 * which reports nothing from there) then ends within one screen instead of
 * scrolling on without end. The cost: a pointer held perfectly still at an
 * edge stops after one screen, and the next movement, even a pixel, starts
 * it again.
 */
export class SelectionEdgeScroller {
  private isArmed = false;
  private blockedSince: number | undefined;
  /** Whether this hold has turned a page: further turns wait longer. */
  private hasTurned = false;
  /** When the previous frame of this hold ran, to scroll by time and not by frame. */
  private lastFrame: number | undefined;
  /** How far, in px, the view has scrolled since the last pointer event. */
  private scrolled = 0;
  /** Whether a page has turned since the last pointer event. */
  private hasTurnedSincePointer = false;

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

  /** A real pointer event with the button held: allow one more screen and turn. */
  pointerMoved(): void {
    this.scrolled = 0;
    this.hasTurnedSincePointer = false;
  }

  next(input: EdgeInput, now: number): EdgeAction {
    if (!this.holds(input.pointer, input.view, input.direction)) {
      this.blockedSince = undefined;
      this.hasTurned = false;
      this.lastFrame = undefined;
      return { type: "none" };
    }
    const elapsed = this.sinceLastFrame(now);
    const push = edgePush(input.pointer, input.view, input.direction);
    const forward = push > 0;
    const room = forward ? input.view.room.forward : input.view.room.back;
    if (room >= 1) {
      this.blockedSince = undefined;
      return this.scroll(input, {
        room,
        forward,
        step: scrollSpeed(push) * elapsed,
      });
    }
    if (input.mode !== "paged") {
      // Nowhere left to go, and nothing to wait for: the next event wakes it.
      return this.sleep();
    }
    this.blockedSince ??= now;
    const dwell = this.hasTurned ? EDGE_TURN_REPEAT_MS : EDGE_TURN_DWELL_MS;
    if (now - this.blockedSince < dwell) {
      return { type: "none" };
    }
    if (this.hasTurnedSincePointer) {
      return this.sleep();
    }
    this.blockedSince = now;
    this.hasTurned = true;
    this.hasTurnedSincePointer = true;
    return { type: "turn", delta: forward ? 1 : -1 };
  }

  /** Scroll by `step` px at most, never past the room or the allowance. */
  private scroll(
    input: EdgeInput,
    move: { room: number; forward: boolean; step: number },
  ): EdgeAction {
    const length =
      input.direction === "horizontal" ? input.view.width : input.view.height;
    const allowed = length - this.scrolled;
    if (allowed < 1) {
      return this.sleep();
    }
    const amount = Math.min(move.room, allowed, move.step);
    if (amount <= 0) {
      return { type: "none" };
    }
    this.scrolled += amount;
    return scrollAlong(input.direction, move.forward ? amount : -amount);
  }

  private sleep(): EdgeAction {
    this.lastFrame = undefined;
    return { type: "sleep" };
  }

  private sinceLastFrame(now: number): number {
    const elapsed =
      this.lastFrame === undefined
        ? FIRST_FRAME_MS
        : Math.min(Math.max(now - this.lastFrame, 0), MAX_FRAME_MS);
    this.lastFrame = now;
    return elapsed;
  }
}

/** px per ms: faster the deeper the pointer is held into the zone, as browsers do. */
function scrollSpeed(push: number): number {
  const depth = Math.abs(push) / EDGE_ZONE_PX;
  return Math.max(
    MIN_SCROLL_PX_PER_MS,
    Math.min(MAX_SCROLL_PX_PER_MS, depth * MAX_SCROLL_PX_PER_MS),
  );
}

function scrollAlong(direction: ScrollDirection, amount: number): EdgeAction {
  return direction === "horizontal"
    ? { type: "scroll", dx: amount, dy: 0 }
    : { type: "scroll", dx: 0, dy: amount };
}

/**
 * Start `load` for `key` unless one started earlier is still running, so a
 * caller that asks every frame while a page's text is not loaded starts one
 * load per page, not one per frame. The key is free again once the load
 * settles, either way.
 */
export function startOnce<Key>(
  pending: Set<Key>,
  key: Key,
  load: () => Promise<void>,
): void {
  if (pending.has(key)) {
    return;
  }
  pending.add(key);
  const settled = (): void => {
    pending.delete(key);
  };
  load().then(settled, settled);
}
