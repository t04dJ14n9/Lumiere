import {
  InteractionToken,
  type InteractionHostCapability,
} from "@embedpdf/plugin-interaction/contract/host";
import { SelectionToken } from "@embedpdf/plugin-selection/contract/host";
import type { PageRef } from "@embedpdf/engine";
import { useOptionalCapability } from "@embedpdf/react/runtime";
import { useEffect, useRef } from "react";
import {
  SelectionEdgeScroller,
  startOnce,
  type EdgeView,
} from "../shared/selection-edge-scroll";
import type { ScrollDirection, ScrollMode } from "../shared/view-settings";
import { useStageApi, type StageApi } from "./stage-capability";

export interface SelectionEdgeScrollInput {
  mode: ScrollMode;
  direction: ScrollDirection;
  step: (delta: 1 | -1) => void;
  /** The Stage element: pointer samples are measured from its box. */
  stageElement: () => HTMLElement | null;
}

type Latest = { input: SelectionEdgeScrollInput; stage: StageApi };

/** The slice of EmbedPDF's selection capability a drag needs: page text loading. */
type PageText = {
  isLoaded: (page: PageRef) => boolean;
  ensureLoaded: (page: PageRef) => Promise<void>;
};

/**
 * A text-selection drag held at the viewer's edge scrolls the view, and in
 * page-by-page scrolling turns the page once it cannot scroll further, so a
 * selection can run on past what is on screen (see `SelectionEdgeScroller`,
 * which also says when an edge starts to hold).
 *
 * EmbedPDF's text selection owns the drag and has no autoscroll, and the
 * interaction hub gives a gesture's moves only to the handler that took it,
 * so this watches instead of taking: a gesture (not touch, whose drags pan)
 * counts once the selection changes after it began. A double click selects
 * its word before the gesture is reported, so holding it at an edge does
 * not scroll. The pointer is read from the document: the Stage listens on
 * the window, so moves past the viewer's edge still arrive while the page
 * that holds the viewer is under the pointer.
 *
 * The press position comes from one document `pointerdown` listener, since
 * the hub's gesture event carries none and the first move may already be
 * inside an edge zone. Nothing else is set up until a drag starts.
 */
export function useSelectionEdgeScroll(input: SelectionEdgeScrollInput): void {
  const interaction = useOptionalCapability(InteractionToken);
  const selection = useOptionalCapability(SelectionToken);
  const stage = useStageApi();
  const latest = useRef<Latest>({ input, stage });
  latest.current = { input, stage };
  useEffect(() => {
    if (!interaction || !selection) {
      return;
    }
    let press: PointerEvent | undefined;
    let drag: EdgeDrag | undefined;
    const stop = (): void => {
      drag?.stop();
      drag = undefined;
    };
    const onPress = (event: PointerEvent): void => {
      press = event;
    };
    document.addEventListener("pointerdown", onPress, true);
    const unsubscribes = [
      interaction.onGestureStarted((event) => {
        stop();
        if (event.pointerType !== "touch" && press) {
          drag = new EdgeDrag({
            interaction,
            text: selection,
            read: () => latest.current,
            press,
            onEnd: stop,
          });
        }
      }),
      selection.onChanged(() => drag?.selectionChanged()),
      interaction.onGestureEnded(stop),
      interaction.onGestureCancelled(stop),
      // The hub drops a gesture on a tool change without reporting it.
      interaction.onToolChanged(stop),
    ];
    return () => {
      stop();
      document.removeEventListener("pointerdown", onPress, true);
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [interaction, selection]);
}

interface EdgeDragOptions {
  interaction: InteractionHostCapability;
  text: PageText;
  read: () => Latest;
  /** The press that began the drag: the first place the pointer was seen. */
  press: PointerEvent;
  /** Ends the drag when the pointer says so and the hub has not. */
  onEnd: () => void;
}

/**
 * One selection drag: follows the pointer and, while it holds an edge, moves
 * the view each frame. The frame loop runs only then: not before the
 * selection starts, nor while the pointer is away from an edge.
 *
 * The drag ends however the pointer says so, not only when the hub reports
 * it: the hub reports neither a release the Stage never receives nor a
 * gesture it drops on its own.
 *
 * A release outside the viewer (see `drag-release.ts`) cannot be seen at
 * all: measured in VS Code 1.148 on Linux, with Playwright-driven input, once
 * the pointer leaves the webview's iframe with a button held, nothing more
 * reaches the page (no moves, no release, no `pointerout`, and
 * `setPointerCapture` does not change that), and nothing in the page can tell
 * a hold from a release. So the view moves only on the strength of pointer
 * events: each real `pointermove` with a button held allows one view-length
 * of scrolling and one page turn (`SelectionEdgeScroller.pointerMoved`),
 * then the loop sleeps until the next. A button released outside therefore
 * stops the scroll within one screen, or after one turn; the pointer coming
 * back (a move with no button) or focus leaving the viewer ends the drag. The
 * cost is that a pointer held perfectly still at an edge scrolls one screen
 * and stops; the next movement, even a pixel, starts it again. A physical
 * pointer, Cursor and a real `blur` in VS Code are not measured.
 */
class EdgeDrag {
  private pointer: PointerEvent;
  /** The Stage's box, measured at the press and again by each frame. */
  private box: DOMRect | undefined;
  private frame = 0;
  /** Whether the selection has changed since the press: the drag selects text. */
  private isSelecting = false;
  /** The view the selection was last extended into, to extend once per move of it. */
  private extendedView = "";
  /** The pages whose text is loading, by object number. */
  private readonly loading = new Set<number>();
  private readonly scroller = new SelectionEdgeScroller();

  constructor(private readonly options: EdgeDragOptions) {
    this.pointer = options.press;
    this.box = options.read().input.stageElement()?.getBoundingClientRect();
    // A press outside the edge zone arms it.
    this.holdsEdge();
    document.addEventListener("pointermove", this.onPointerMove, true);
    document.addEventListener("pointerup", this.onPointerEnd, true);
    document.addEventListener("pointercancel", this.onPointerEnd, true);
    // Focus leaving the viewer takes the release with it.
    window.addEventListener("blur", this.onBlur);
  }

  selectionChanged(): void {
    this.isSelecting = true;
    this.wake();
  }

  stop(): void {
    document.removeEventListener("pointermove", this.onPointerMove, true);
    document.removeEventListener("pointerup", this.onPointerEnd, true);
    document.removeEventListener("pointercancel", this.onPointerEnd, true);
    window.removeEventListener("blur", this.onBlur);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointer.pointerId) {
      return;
    }
    if (event.buttons === 0) {
      // The release happened where this page could not see it.
      this.options.onEnd();
      return;
    }
    this.pointer = event;
    this.scroller.pointerMoved();
    this.wake();
  };

  private readonly onPointerEnd = (event: PointerEvent): void => {
    if (event.pointerId === this.pointer.pointerId) {
      this.options.onEnd();
    }
  };

  private readonly onBlur = (): void => this.options.onEnd();

  /**
   * Note the pointer, and start the frame loop if it holds an edge of a drag
   * that selects. A running loop means the edge is armed already.
   */
  private wake(): void {
    if (!this.frame && this.holdsEdge() && this.isSelecting) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  /** Cheap enough for every move of every gesture: no layout is read. */
  private holdsEdge(): boolean {
    const { box } = this;
    return (
      box !== undefined &&
      this.scroller.holds(
        pointerIn(box, this.pointer),
        box,
        this.options.read().input.direction,
      )
    );
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const { input, stage } = this.options.read();
    const box = input.stageElement()?.getBoundingClientRect();
    if (!box) {
      return;
    }
    this.box = box;
    const pointer = pointerIn(box, this.pointer);
    const isHolding = this.scroller.holds(pointer, box, input.direction);
    // Called also away from an edge, which restarts the page-turn dwell.
    const action = this.scroller.next(
      {
        pointer,
        view: edgeView(stage, input.direction),
        mode: input.mode,
        direction: input.direction,
      },
      now,
    );
    if (!isHolding || action.type === "sleep") {
      // The next pointer event with a button held wakes the loop.
      return;
    }
    this.frame = requestAnimationFrame(this.tick);
    if (action.type === "scroll") {
      stage.scrollBy({ left: action.dx, top: action.dy, behavior: "instant" });
    } else if (action.type === "turn") {
      input.step(action.delta);
    }
    this.extendSelection(stage, pointer, box);
  };

  /**
   * The pointer held still sends no moves, so after the view moved under it
   * the selection would stop where it was. Send the move a source would
   * have sent, at the nearest point inside the view, once the view (or a
   * turned page, which may arrive a few frames later) has changed.
   */
  private extendSelection(
    stage: StageApi,
    pointer: { x: number; y: number },
    box: DOMRect,
  ): void {
    const { interaction, text } = this.options;
    const inside = {
      x: Math.min(Math.max(pointer.x, 1), box.width - 1),
      y: Math.min(Math.max(pointer.y, 1), box.height - 1),
    };
    const page = stage.getPageAt(inside);
    const metrics = stage.getScrollMetrics();
    const view = `${page?.ref.objectNumber}:${metrics.scrollLeft}:${metrics.scrollTop}`;
    if (!page || view === this.extendedView) {
      return;
    }
    if (this.extendedView === "") {
      // Real moves already reached the selection where the drag began.
      this.extendedView = view;
      return;
    }
    if (!text.isLoaded(page.ref)) {
      // A move onto a page whose text is not loaded yet only starts loading
      // it, and a still pointer sends no other: try again next frame, with
      // the load started once.
      startOnce(this.loading, page.ref.objectNumber, () =>
        text.ensureLoaded(page.ref),
      );
      return;
    }
    this.extendedView = view;
    interaction.dispatchPointer({
      phase: "move",
      viewport: inside,
      page,
      project: (target) => stage.viewportToPage(target, inside),
      modifiers: {
        shift: this.pointer.shiftKey,
        alt: this.pointer.altKey,
        ctrl: this.pointer.ctrlKey,
        meta: this.pointer.metaKey,
      },
      pointerType: this.pointer.pointerType === "pen" ? "pen" : "mouse",
    });
  }
}

/** The pointer in the Stage's own px, which may lie outside its box. */
function pointerIn(
  box: DOMRect,
  event: PointerEvent,
): { x: number; y: number } {
  return { x: event.clientX - box.left, y: event.clientY - box.top };
}

/** The view's size and its room to scroll along the reading axis. */
function edgeView(stage: StageApi, direction: ScrollDirection): EdgeView {
  const view = stage.getScrollMetrics();
  const room =
    direction === "horizontal"
      ? {
          back: view.scrollLeft,
          forward: view.scrollWidth - view.clientWidth - view.scrollLeft,
        }
      : {
          back: view.scrollTop,
          forward: view.scrollHeight - view.clientHeight - view.scrollTop,
        };
  return { width: view.clientWidth, height: view.clientHeight, room };
}
