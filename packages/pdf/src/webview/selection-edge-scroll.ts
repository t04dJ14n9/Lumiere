import {
  InteractionToken,
  type InteractionHostCapability,
} from "@embedpdf/plugin-interaction/contract/host";
import { SelectionToken } from "@embedpdf/plugin-selection/contract/host";
import { useOptionalCapability } from "@embedpdf/react/runtime";
import { useEffect, useRef } from "react";
import {
  SelectionEdgeScroller,
  edgePush,
  type EdgeView,
} from "../shared/selection-edge-scroll";
import type { ScrollDirection, ScrollMode } from "../shared/view-settings";
import { SelectionFollower, type PageText } from "./selection-follow";
import { useStageApi, type StageApi } from "./stage-capability";
import { useTextAccess, type TextAccess } from "./text-access";

export interface SelectionEdgeScrollInput {
  mode: ScrollMode;
  direction: ScrollDirection;
  step: (delta: 1 | -1) => void;
  /** The Stage element: pointer samples are measured from its box. */
  stageElement: () => HTMLElement | null;
}

type Latest = {
  input: SelectionEdgeScrollInput;
  stage: StageApi;
  text: TextAccess | null;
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
  const text = useTextAccess();
  const latest = useRef<Latest>({ input, stage, text });
  latest.current = { input, stage, text };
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
      selection.onChanged(({ range }) => {
        if (range) {
          drag?.selectionChanged();
        } else {
          stop();
        }
      }),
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
 * a hold from a release. So a button released outside the webview keeps the
 * view moving until the pointer comes back (its first move with no button
 * ends the drag), focus leaves the viewer, or the document ends. That is
 * accepted: the alternative, a limit per pointer event, would stop a
 * pointer held still at an edge after one screen and so end a selection
 * that should run over several pages. A physical pointer, Cursor and a real
 * `blur` in VS Code are not measured.
 */
class EdgeDrag {
  private pointer: PointerEvent;
  /** The Stage's box, measured at the press and again by each frame. */
  private box: DOMRect | undefined;
  private frame = 0;
  private isEnded = false;
  /** Whether the selection has changed since the press: the drag selects text. */
  private isSelecting = false;
  private readonly scroller = new SelectionEdgeScroller();
  private readonly follower: SelectionFollower;

  constructor(private readonly options: EdgeDragOptions) {
    this.follower = new SelectionFollower({
      interaction: options.interaction,
      text: options.text,
      access: () => options.read().text,
    });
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
    this.isEnded = true;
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
   * that selects. Sample even with a frame pending: the pointer can leave
   * the zone and come back between frames, interrupting the dwell.
   */
  private wake(): void {
    if (this.holdsEdge() && !this.frame && this.isSelecting) {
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
    if (!isHolding) {
      // The next pointer move wakes the loop.
      return;
    }
    // Scheduled first: a move that ends the drag (the hub reports it at once)
    // cancels it. A sleeping loop stops, but not before the selection has
    // caught up.
    const isSleeping = action.type === "sleep";
    if (!isSleeping) {
      this.frame = requestAnimationFrame(this.tick);
    }
    if (action.type === "scroll") {
      stage.scrollBy({ left: action.dx, top: action.dy, behavior: "instant" });
    } else if (action.type === "turn") {
      input.step(action.delta);
    }
    // After the view moved, or a turned page arrived a few frames later.
    const isWaiting = this.follower.follow(stage, {
      pointer,
      view: box,
      source: this.pointer,
      side: edgePush(pointer, box, input.direction) > 0 ? 1 : -1,
      direction: input.direction,
    });
    if (isSleeping && isWaiting && !this.isEnded) {
      this.frame = requestAnimationFrame(this.tick);
    }
  };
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
  return {
    width: view.clientWidth,
    height: view.clientHeight,
    room,
    canTurn: { back: stage.canGoPrevious(), forward: stage.canGoNext() },
  };
}
