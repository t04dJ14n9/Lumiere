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
 * selection can run on past what is on screen (see `SelectionEdgeScroller`).
 *
 * EmbedPDF's text selection owns the drag and has no autoscroll, and the
 * interaction hub gives a gesture's moves only to the handler that took it,
 * so this watches instead of taking: a gesture (not touch, whose drags pan)
 * counts once the selection changes after it began. A double click selects
 * its word before the gesture is reported, so holding it at an edge does
 * not scroll. The pointer is read from the document: the Stage captures
 * it, so moves past the viewer's edge still arrive while it is over the
 * page that holds the viewer.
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
    let drag: EdgeDrag | undefined;
    const stop = (): void => {
      drag?.stop();
      drag = undefined;
    };
    const unsubscribes = [
      interaction.onGestureStarted((event) => {
        stop();
        if (event.pointerType !== "touch") {
          drag = new EdgeDrag(interaction, selection, () => latest.current);
        }
      }),
      selection.onChanged(() => drag?.selectionMoved()),
      interaction.onGestureEnded(stop),
      interaction.onGestureCancelled(stop),
    ];
    return () => {
      stop();
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [interaction, selection]);
}

/** One selection drag: follows the pointer and moves the view each frame. */
class EdgeDrag {
  private pointer: PointerEvent | undefined;
  private frame = 0;
  /** The view the selection was last extended into, to extend once per move of it. */
  private extendedView = "";
  private readonly scroller = new SelectionEdgeScroller();

  constructor(
    private readonly interaction: InteractionHostCapability,
    private readonly text: PageText,
    private readonly read: () => Latest,
  ) {
    document.addEventListener("pointermove", this.onPointerMove, true);
  }

  selectionMoved(): void {
    if (!this.frame) {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  stop(): void {
    document.removeEventListener("pointermove", this.onPointerMove, true);
    cancelAnimationFrame(this.frame);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    this.pointer = event;
  };

  private readonly tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const { input, stage } = this.read();
    const element = input.stageElement();
    if (!this.pointer || !element) {
      return;
    }
    const box = element.getBoundingClientRect();
    const pointer = {
      x: this.pointer.clientX - box.left,
      y: this.pointer.clientY - box.top,
    };
    const action = this.scroller.next(
      {
        pointer,
        view: edgeView(stage, input.direction),
        mode: input.mode,
        direction: input.direction,
      },
      now,
    );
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
    const inside = {
      x: Math.min(Math.max(pointer.x, 1), box.width - 1),
      y: Math.min(Math.max(pointer.y, 1), box.height - 1),
    };
    const page = stage.getPageAt(inside);
    const metrics = stage.getScrollMetrics();
    const view = `${page?.ref.objectNumber}:${metrics.scrollLeft}:${metrics.scrollTop}`;
    if (!page || !this.pointer || view === this.extendedView) {
      return;
    }
    if (this.extendedView === "") {
      // Real moves already reached the selection where the drag began.
      this.extendedView = view;
      return;
    }
    if (!this.text.isLoaded(page.ref)) {
      // A move onto a page whose text is not loaded yet only starts loading
      // it, and a still pointer sends no other: try again next frame.
      void this.text.ensureLoaded(page.ref);
      return;
    }
    this.extendedView = view;
    this.interaction.dispatchPointer({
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
