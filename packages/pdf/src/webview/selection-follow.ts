import type { InteractionHostCapability } from "@embedpdf/plugin-interaction/contract/host";
import type { PageRef } from "@embedpdf/engine";
import { isPastEnd, nearestPage } from "../shared/selection-edge-end";
import { startOnce } from "../shared/selection-edge-scroll";
import { textEnds } from "../shared/text-boxes";
import type { ScrollDirection } from "../shared/view-settings";
import type { StageApi } from "./stage-capability";
import type { TextAccess } from "./text-access";

type Point = { x: number; y: number };

/** The slice of EmbedPDF's selection capability a drag needs. */
export type PageText = {
  isLoaded: (page: PageRef) => boolean;
  isOverText: (page: PageRef, point: Point) => boolean;
  ensureLoaded: (page: PageRef) => Promise<void>;
  extendTo: (page: PageRef, point: Point) => void;
};

/** Where a drag held at an edge stands, for the selection to follow it. */
export interface Held {
  /** The pointer in Stage viewport px; it may lie outside the view. */
  pointer: Point;
  view: { width: number; height: number };
  /** The pointer event it came from: its keys and kind go with the move. */
  source: PointerEvent;
  /** 1 held at the trailing edge, -1 at the leading edge. */
  side: 1 | -1;
  direction: ScrollDirection;
}

interface FollowOptions {
  interaction: Pick<InteractionHostCapability, "dispatchPointer">;
  text: PageText;
  /** The page text reader, once the document is ready. */
  access: () => Pick<TextAccess, "layoutOf"> | null;
}

/** The first and last drawn characters of a page, as page points; null for none. */
type Ends = { first: Point; last: Point } | null;

/**
 * Makes the selection follow a drag held at an edge. The pointer held still
 * sends no moves, so after the view moves under it the selection would stop
 * where it was: this sends it the move a source would have sent.
 *
 * Text selection extends only to a character the pointer is near. A pointer
 * past the end of a page's text, in a margin or beyond the paper (a page
 * shorter than the viewer leaves its edge zone below the paper), reaches no
 * character, so the move would extend nothing and a held page turn would
 * leave the selection on the page it began on. There the selection is taken
 * to the end of the page's text on that side instead, as an editor does for
 * a drag past its last line.
 */
export class SelectionFollower {
  /** What the selection was last extended into, to extend once per change of it. */
  private extended = "";
  /** The ends of each page's text, by object number; null where it has none. */
  private readonly ends = new Map<number, Ends>();
  private readonly reading = new Set<number>();
  private readonly loading = new Set<number>();
  /** Pages whose text would not load: not asked for again. */
  private readonly failed = new Set<number>();

  constructor(private readonly options: FollowOptions) {}

  /** Follow the pointer; true while it waits for a page's text, so ask again. */
  follow(stage: StageApi, held: Held): boolean {
    const inside = {
      x: Math.min(Math.max(held.pointer.x, 1), held.view.width - 1),
      y: Math.min(Math.max(held.pointer.y, 1), held.view.height - 1),
    };
    const hit = stage.getPageAt(inside);
    const ref = hit?.ref ?? nearestPageAt(stage, inside);
    const end = ref && this.pastEnd(stage, ref, inside, held);
    if (end === "reading") {
      return true;
    }
    if (end) {
      const state = this.textState(end.ref);
      if (state !== "ready") {
        return state === "loading";
      }
      // Past the last glyph on the scroll axis can still be on another line.
      if (!hit || !this.options.text.isOverText(hit.ref, hit.point)) {
        this.extendToEnd(end);
        return false;
      }
    }
    return this.extendToPointer(stage, hit, inside, held.source);
  }

  /** The end of the page's text the pointer has gone past, if it has. */
  private pastEnd(
    stage: StageApi,
    ref: PageRef,
    inside: Point,
    held: Held,
  ): { ref: PageRef; point: Point; side: 1 | -1 } | "reading" | undefined {
    const ends = this.endsOf(ref);
    if (ends === undefined) {
      return "reading";
    }
    const point = ends && (held.side > 0 ? ends.last : ends.first);
    const onScreen = point && stage.pageToViewport(ref, point);
    return point &&
      onScreen &&
      isPastEnd(held.side, inside, onScreen, held.direction)
      ? { ref, point, side: held.side }
      : undefined;
  }

  /** The ends of a page's text; undefined while its layout is read. */
  private endsOf(ref: PageRef): Ends | undefined {
    const key = ref.objectNumber;
    const known = this.ends.get(key);
    const access = this.options.access();
    if (known !== undefined || !access) {
      return known ?? null;
    }
    startOnce(this.reading, key, () =>
      access.layoutOf(ref).then(
        (layout) => {
          this.ends.set(key, textEnds(layout) ?? null);
        },
        () => {
          this.ends.set(key, null);
        },
      ),
    );
    return undefined;
  }

  private extendToEnd(end: { ref: PageRef; point: Point; side: 1 | -1 }): void {
    const key = `end:${end.ref.objectNumber}:${end.side}`;
    if (key === this.extended) {
      return;
    }
    this.options.text.extendTo(end.ref, end.point);
    this.extended = key;
  }

  /** The move the pointer would have sent, at the nearest point inside the view. */
  private extendToPointer(
    stage: StageApi,
    hit: ReturnType<StageApi["getPageAt"]>,
    inside: Point,
    source: PointerEvent,
  ): boolean {
    const metrics = stage.getScrollMetrics();
    const view = `${hit?.ref.objectNumber}:${metrics.scrollLeft}:${metrics.scrollTop}`;
    if (!hit || view === this.extended) {
      return false;
    }
    if (this.extended === "") {
      // Real moves already reached the selection where the drag began.
      this.extended = view;
      return false;
    }
    // A move onto a page whose text is not loaded yet only starts loading it,
    // and a still pointer sends no other: try again next frame.
    const state = this.textState(hit.ref);
    if (state !== "ready") {
      return state === "loading";
    }
    this.extended = view;
    this.options.interaction.dispatchPointer({
      phase: "move",
      viewport: inside,
      page: hit,
      project: (target) => stage.viewportToPage(target, inside),
      modifiers: {
        shift: source.shiftKey,
        alt: source.altKey,
        ctrl: source.ctrlKey,
        meta: source.metaKey,
      },
      pointerType: source.pointerType === "pen" ? "pen" : "mouse",
    });
    return false;
  }

  /** Whether the selection can use a page's text yet; it is asked for once. */
  private textState(ref: PageRef): "ready" | "loading" | "failed" {
    const key = ref.objectNumber;
    if (this.options.text.isLoaded(ref)) {
      return "ready";
    }
    if (this.failed.has(key)) {
      return "failed";
    }
    startOnce(this.loading, key, () =>
      this.options.text.ensureLoaded(ref).finally(() => {
        // EmbedPDF also resolves a failed read; only isLoaded means ready.
        if (!this.options.text.isLoaded(ref)) {
          this.failed.add(key);
        }
      }),
    );
    return "loading";
  }
}

/** The page nearest a viewport point on screen, for a point past the paper. */
function nearestPageAt(stage: StageApi, point: Point): PageRef | undefined {
  return nearestPage(
    stage.listVisiblePages().map((page) => ({
      page: page.ref,
      left: page.screenX,
      top: page.screenY,
      right: page.screenX + page.transform.viewWidth,
      bottom: page.screenY + page.transform.viewHeight,
    })),
    point,
  );
}
