import type { EditorView } from "@codemirror/view";
import { widgetEditor } from "./widget-measure";

interface Point {
  x: number;
  y: number;
}

interface Drawing {
  /** Client coordinates at scroll offset zero (unchanged by browser clamping). */
  left: number;
  top: number;
  width: number;
  height: number;
}

interface WheelSurface {
  element: Element;
  scroller: Element;
}

type MeasuringEditor = Pick<EditorView, "requestMeasure" | "scaleX" | "scaleY">;

/**
 * One synchronous rectangle at gesture start. Wheel events between paints
 * project from it without flushing the layout just changed by the last event.
 * The editor's existing measure supplies the actual drawing after reflow: an
 * inline image can wrap, or a zoomed twin earlier in the note can move it.
 */
export class WheelZoomAnchor {
  private readonly note: Element | null;
  private drawing?: Drawing;
  private projectedScroll?: Point;

  constructor(
    private readonly surface: WheelSurface,
    private readonly editor: MeasuringEditor | null = widgetEditor(
      surface.element,
    ),
  ) {
    this.note = surface.scroller.closest(".cm-scroller");
  }

  /** Capture the point before the resize (and before either scroll offset is clamped). */
  beforeZoom(
    client: Point,
    scale: number,
    isCurrent: () => boolean,
  ): () => void {
    const box = this.drawing ?? this.readDrawing();
    if (box.width <= 0 || box.height <= 0) {
      // An image still loading has no point to pin. Try on the next tick.
      return () => {};
    }
    const pointer = this.scrollUnits(client);
    const scroll = this.projectedScroll ?? this.scroll();
    const fraction = {
      x: (pointer.x - box.left + scroll.x) / box.width,
      y: (pointer.y - box.top + scroll.y) / box.height,
    };
    const next = {
      ...box,
      width: box.width * scale,
      height: box.height * scale,
    };
    const projected = scrollForPoint(next, fraction, pointer);
    this.projectedScroll = projected;
    this.drawing = next;
    return () => {
      if (!this.editor) {
        this.setScroll(projected);
        delete this.projectedScroll;
        return;
      }
      this.editor.requestMeasure({
        key: this.surface.element,
        read: () => this.readDrawing(),
        write: (actual) => {
          // CM and keepTextBelowStill may adjust scrolling after measure
          // writes. Restore absolute offsets after both, before this paint.
          queueMicrotask(() => {
            if (
              this.projectedScroll === projected &&
              isCurrent() &&
              this.surface.element.isConnected
            ) {
              this.drawing = actual;
              this.setScroll(scrollForPoint(actual, fraction, pointer));
              delete this.projectedScroll;
            }
          });
        },
      });
    };
  }

  private scroll(): Point {
    return {
      x: this.surface.scroller.scrollLeft,
      y: this.note?.scrollTop ?? 0,
    };
  }

  private setScroll(point: Point): void {
    this.surface.scroller.scrollLeft = point.x;
    if (this.note) {
      this.note.scrollTop = point.y;
    }
  }

  private readDrawing(): Drawing {
    const { left, top, width, height } =
      this.surface.element.getBoundingClientRect();
    const scroll = this.scroll();
    const origin = this.scrollUnits({ x: left, y: top });
    const size = this.scrollUnits({ x: width, y: height });
    return {
      left: origin.x + scroll.x,
      top: origin.y + scroll.y,
      width: size.x,
      height: size.y,
    };
  }

  /** Client pixels can be scaled; scrollLeft/Top are in unscaled CSS pixels. */
  private scrollUnits(point: Point): Point {
    return {
      x: point.x / (this.editor?.scaleX || 1),
      y: point.y / (this.editor?.scaleY || 1),
    };
  }
}

function scrollForPoint(box: Drawing, fraction: Point, pointer: Point): Point {
  return {
    x: box.left + box.width * fraction.x - pointer.x,
    y: box.top + box.height * fraction.y - pointer.y,
  };
}
